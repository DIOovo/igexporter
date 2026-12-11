import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("second export trial in isolated PostgreSQL", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    }
  }, 30_000);

  afterAll(async () => db.close());

  async function subject(variant: "bonus" | "control") {
    let id: string;
    do {
      id = randomUUID();
    } while ((createHash("md5").update(`second-export-trial-v1:${id}`).digest()[0] < 128) !== (variant === "bonus"));
    await db.query("select public.ensure_billing_subject($1)", [id]);
    return id;
  }

  async function reserve(id: string, amount: number) {
    const usage = randomUUID();
    const { rows } = await db.query<{ reserved_rows: number }>(
      "select * from public.reserve_export_rows($1,$2,$3)", [id, amount, usage],
    );
    expect(rows[0].reserved_rows).toBe(amount);
    return usage;
  }

  async function spend(id: string, amount = 200) {
    const usage = await reserve(id, amount);
    await db.query("select public.settle_export_rows($1,$2)", [usage, amount]);
  }

  async function claim(id: string) {
    const { rows } = await db.query<{ outcome: string }>(
      "select public.claim_second_export_trial($1) as outcome", [id],
    );
    return rows[0].outcome;
  }

  async function balance(id: string) {
    const { rows } = await db.query(
      "select * from public.billing_row_balance($1)", [id],
    );
    return rows[0];
  }

  it("keeps the first 200 rows and excludes reserved or partly used credits", async () => {
    const id = await subject("bonus");
    expect(await balance(id)).toEqual({ total_rows: 200, remaining_rows: 200 });
    expect(await claim(id)).toBe("ineligible");
    await spend(id, 100);
    const usage = await reserve(id, 100);
    expect(await claim(id)).toBe("ineligible");
    await db.query("select public.release_export_rows($1)", [usage]);
    expect(await balance(id)).toEqual({ total_rows: 200, remaining_rows: 100 });
    expect(await claim(id)).toBe("ineligible");
  });

  it("grants 50 rows once, consumes them via the ordinary ledger, and expires only unused rows", async () => {
    const id = await subject("bonus");
    await spend(id);
    expect((await Promise.all([claim(id), claim(id)])).sort()).toEqual(["bonus", "ineligible"]);
    expect(await balance(id)).toEqual({ total_rows: 250, remaining_rows: 50 });
    const { rows } = await db.query(
      `select billing_period_end - created_at = interval '7 days' as valid_for_week
       from public.entitlement_grants where billing_subject_id=$1 and plan='export_trial'`, [id],
    );
    expect(rows).toEqual([{ valid_for_week: true }]);
    await spend(id, 20);
    expect(await balance(id)).toEqual({ total_rows: 250, remaining_rows: 30 });
    await db.query(
      "update public.entitlement_grants set billing_period_end=now() where billing_subject_id=$1 and plan='export_trial'", [id],
    );
    expect(await balance(id)).toEqual({ total_rows: 200, remaining_rows: 0 });
    expect(await claim(id)).toBe("ineligible");
  });

  it("leaves the control group and previous buyers on their existing balances", async () => {
    const control = await subject("control");
    await spend(control);
    expect(await claim(control)).toBe("control");
    expect(await claim(control)).toBe("control");
    expect(await balance(control)).toEqual({ total_rows: 200, remaining_rows: 0 });

    const buyer = await subject("bonus");
    await spend(buyer);
    await db.query("insert into public.entitlement_grants (billing_subject_id,plan,rows_total) values ($1,'starter',3000)", [buyer]);
    await spend(buyer, 3000);
    expect(await claim(buyer)).toBe("ineligible");
    expect(await balance(buyer)).toEqual({ total_rows: 3200, remaining_rows: 0 });
  });

  it("holds the same daily IP limit after a bonus grant", async () => {
    const id = await subject("bonus");
    await spend(id);
    expect(await claim(id)).toBe("bonus");
    const ip = "a".repeat(64);
    await db.query(
      "insert into public.daily_export_ip_usage (ip_hash,usage_date,export_count) values ($1,(now() at time zone 'UTC')::date,3)", [ip],
    );
    await expect(db.query("select public.create_export_job($1,$2,$3,'sample',50,200,$4)", [
      id, randomUUID(), randomUUID(), ip,
    ])).rejects.toThrow("daily export limit reached");
    expect(await balance(id)).toEqual({ total_rows: 250, remaining_rows: 50 });

    const { rows } = await db.query(
      "select public.create_export_job($1,$2,$3,'sample',10000,200,$4) as job",
      [id, randomUUID(), randomUUID(), "c".repeat(64)],
    );
    expect(rows[0]).toMatchObject({ job: { reserved_rows: 50, status: "ready" } });
    expect(await balance(id)).toEqual({ total_rows: 250, remaining_rows: 0 });
  });

  it("preserves issued allocations when merging aliases without stacking two active bonuses", async () => {
    const canonical = await subject("bonus");
    const alias = await subject("bonus");
    await spend(canonical);
    await spend(alias);
    expect(await claim(canonical)).toBe("bonus");
    expect(await claim(alias)).toBe("bonus");
    await spend(alias, 10);
    const emailHash = "b".repeat(64);
    await db.query("select * from public.find_or_create_billing_customer($1,$2)", [emailHash, canonical]);
    await db.exec("set role service_role");
    try {
      await db.query("select public.verify_and_merge_billing_subject($1,$2)", [alias, emailHash]);
    } finally {
      await db.exec("reset role");
    }
    expect(await balance(canonical)).toEqual({ total_rows: 250, remaining_rows: 50 });
    expect(await claim(alias)).toBe("ineligible");
    const { rows } = await db.query(
      `select max(a.rows_consumed)::int as consumed from public.entitlement_usage_allocations a
       join public.entitlement_grants g on g.id=a.grant_id
       where g.billing_subject_id=$1 and g.plan='export_trial' and g.billing_period_end<=now()`, [canonical],
    );
    expect(rows).toEqual([{ consumed: 10 }]);
  });

  it("honors Free OFF and keeps the database RPC private", async () => {
    const id = await subject("bonus");
    await spend(id);
    try {
      await db.exec("update public.site_feature_flags set enabled=false where key='free_export_enabled'");
      expect(await claim(id)).toBe("ineligible");
      expect(await balance(id)).toEqual({ total_rows: 200, remaining_rows: 0 });
    } finally {
      await db.exec("update public.site_feature_flags set enabled=true where key='free_export_enabled'");
    }
    const { rows } = await db.query(
      `select has_function_privilege('anon','public.claim_second_export_trial(uuid)','execute') as anon,
       has_function_privilege('authenticated','public.claim_second_export_trial(uuid)','execute') as authenticated,
       has_function_privilege('service_role','public.claim_second_export_trial(uuid)','execute') as service_role`,
    );
    expect(rows).toEqual([{ anon: false, authenticated: false, service_role: true }]);
  });
});
