import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("export metadata and coverage migration", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const directory = new URL("../supabase/migrations/", import.meta.url);
    const migrations = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();
    for (const file of migrations) {
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    }
  }, 30_000);

  afterAll(async () => db.close());

  async function createJob(reserved: number) {
    const subject = randomUUID();
    const job = randomUUID();
    const usage = randomUUID();
    const lease = randomUUID();
    await db.query("select public.create_export_job($1,$2,$3,'test_profile',$4,200,$5)", [
      subject, job, usage, reserved, subject.replaceAll("-", "").repeat(2),
    ]);
    await db.query("select public.claim_export_job_batch($1,$2,$3)", [job, subject, lease]);

    async function append(page: number, payload: object, cursor: string | null = null, nextCursor: string | null = null) {
      const { rows } = await db.query<{ checkpoint: Record<string, unknown> }>(
        "select public.append_export_job_page($1,$2,$3,$4,$5,$6,$7,50,5,$8) as checkpoint",
        [job, subject, lease, page, cursor, nextCursor, nextCursor !== null, JSON.stringify(payload)],
      );
      return rows[0].checkpoint;
    }

    return { job, subject, usage, append };
  }

  it("keeps legacy append calls and service-role permissions, and deduplicates renamed accounts by ID", async () => {
    const { job, append } = await createJob(3);
    const id = "90071992547409931";
    await append(1, [{ username: "legacy" }], null, "second");
    const secondPage = { reported_total: 3, rows: [
      { username: "first_name", instagram_user_id: id, is_private: false },
    ] };
    await append(2, secondPage, "second", "third");
    expect(await append(2, secondPage, "second", "third")).toMatchObject({
      checkpoint_applied: false, unique_rows: 2, credits_used: 10,
    });
    const result = await append(3, { rows: [
      { username: "after_rename", instagram_user_id: id },
      { username: "private_member", instagram_user_id: "10", is_private: true },
      { username: "LEGACY" },
    ] }, "third");
    expect(result).toMatchObject({
      unique_rows: 3, duplicate_rows_dropped: 2, quota_rows_skipped: 0,
      provider_reported_total: 3, stop_reason: null,
    });
    const stored = await db.query("select username, instagram_user_id, is_private from public.export_job_rows where job_id = $1 order by ordinal", [job]);
    expect(stored.rows).toEqual([
      { username: "legacy", instagram_user_id: null, is_private: null },
      { username: "first_name", instagram_user_id: id, is_private: false },
      { username: "private_member", instagram_user_id: "10", is_private: true },
    ]);

    const signature = "public.append_export_job_page(uuid,uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer)";
    const access = await db.query(`select has_function_privilege('anon', $1::text, 'EXECUTE') as anon,
      has_function_privilege('authenticated', $1::text, 'EXECUTE') as authenticated,
      has_function_privilege('service_role', $1::text, 'EXECUTE') as service_role`, [signature]);
    expect(access.rows).toEqual([{ anon: false, authenticated: false, service_role: true }]);
  });

  it("persists a 50-row upstream shortfall and settles only the delivered rows even on replay", async () => {
    const { job, subject, usage, append } = await createJob(200);
    const checkpoint = await append(1, {
      reported_total: 5_678,
      rows: Array.from({ length: 50 }, (_, index) => ({ username: `user_${index}` })),
    });
    expect(checkpoint).toMatchObject({ unique_rows: 50, has_more: false, stop_reason: "upstream_shortfall" });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await db.query("select public.finalize_export_job($1,$2,'partial','upstream_shortfall')", [job, subject]);
    }
    const settled = await db.query("select status, rows_reserved, rows_consumed from public.entitlement_usage where id = $1", [usage]);
    expect(settled.rows).toEqual([{ status: "committed", rows_reserved: 200, rows_consumed: 50 }]);
  });

  it("carries incompleteness across pages and separates empty lists from zero-row shortfalls", async () => {
    const partial = await createJob(3);
    await partial.append(1, { rows: [{ username: "first" }], coverage_incomplete: true, reported_total: 2 }, null, "second");
    expect(await partial.append(2, { rows: [{ username: "second" }] }, "second")).toMatchObject({
      unique_rows: 2, provider_coverage_incomplete: true, stop_reason: "upstream_shortfall",
    });
    const empty = await createJob(3);
    expect(await empty.append(1, { reported_total: 0, rows: [] })).toMatchObject({ unique_rows: 0, stop_reason: null });
    const failed = await createJob(3);
    expect(await failed.append(1, { reported_total: 10, rows: [] })).toMatchObject({ unique_rows: 0, stop_reason: "upstream_shortfall" });
    await db.query("select public.finalize_export_job($1,$2,'failed','upstream_shortfall')", [failed.job, failed.subject]);
    const released = await db.query("select status, rows_consumed from public.entitlement_usage where id = $1", [failed.usage]);
    expect(released.rows).toEqual([{ status: "released", rows_consumed: 0 }]);
  });

  it.each([
    { reported_total: 4, rows: [{ username: "first" }] },
    { rows: [{ username: "first" }, { username: "quota_skipped" }] },
  ])("distinguishes a terminal allowance stop from upstream under-delivery", async (payload) => {
    const { append } = await createJob(1);
    expect(await append(1, payload)).toMatchObject({
      unique_rows: 1, has_more: false, stop_reason: "allowance_limit",
    });
  });
});
