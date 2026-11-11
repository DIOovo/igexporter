import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

describe("dynamic Free flag in isolated PostgreSQL", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(directory)).filter((file) => /^\d+.*\.sql$/.test(file)).sort()) {
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    }
  });
  afterAll(async () => { await db?.close(); });
  const toggle = (enabled: boolean) => db.query("update public.site_feature_flags set enabled=$1 where key='free_export_enabled'", [enabled]);
  beforeEach(async () => { await toggle(true); });
  async function ensure(id = randomUUID()) {
    await db.query("select public.ensure_billing_subject($1)", [id]);
    return id;
  }
  async function grants(id: string) {
    return (await db.query<{ plan: string; rows_total: number }>("select plan,rows_total from public.entitlement_grants where billing_subject_id=$1", [id])).rows;
  }
  async function reserve(id: string, rows = 200) {
    const usage = randomUUID();
    const result = await db.query<{ reserved_rows: number }>("select * from public.reserve_export_rows($1,$2,$3)", [id, rows, usage]);
    return { usage, rows: result.rows[0].reserved_rows };
  }
  it("ON grants exactly 200 once, including repeated/concurrent initialization", async () => {
    const id = randomUUID();
    await Promise.all(Array.from({ length: 10 }, () => ensure(id)));
    expect(await grants(id)).toEqual([{ plan: "free", rows_total: 200 }]);
  });
  it("OFF still creates a subject, but grants and reserves zero rows", async () => {
    await toggle(false);
    const id = await ensure();
    expect((await db.query("select id from public.billing_subjects where id=$1", [id])).rows).toHaveLength(1);
    expect(await grants(id)).toEqual([]);
    expect((await reserve(id)).rows).toBe(0);
  });
  it("direct create RPC cannot bypass OFF or consume a daily slot on failure", async () => {
    await toggle(false);
    const id = await ensure();
    const ip = "f".repeat(64);
    await expect(db.query("select * from public.create_export_job($1,$2,$3,'example',200,200,$4,3600)", [id, randomUUID(), randomUUID(), ip]))
      .rejects.toThrow("insufficient export allowance");
    expect((await db.query("select id from public.export_jobs where billing_subject_id=$1", [id])).rows).toHaveLength(0);
    expect((await db.query("select * from public.daily_export_ip_usage where ip_hash=$1", [ip])).rows).toHaveLength(0);
  });
  it("OFF preserves and settles a legacy 500-row Free balance", async () => {
    const id = await ensure();
    // Fixture for a pre-017 grant, not a migration update.
    await db.query("update public.entitlement_grants set rows_total=500 where billing_subject_id=$1", [id]);
    await toggle(false);
    await ensure(id);
    const reservation = await reserve(id, 500);
    expect(reservation.rows).toBe(500);
    await db.query("select public.settle_export_rows($1,50)", [reservation.usage]);
    expect(await grants(id)).toEqual([{ plan: "free", rows_total: 500 }]);
    expect((await db.query<{ remaining_rows: number }>("select * from public.billing_row_balance($1)", [id])).rows[0].remaining_rows).toBe(450);
  });
  it.each(["starter", "scale", "scale_pack", "subscription", "pro_49"])("OFF preserves new %s paid allocation without a Free prerequisite", async (plan) => {
    await toggle(false);
    const id = await ensure();
    await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total,billing_period_start,billing_period_end) values($1,$2,3000,now(),now()+interval '1 year')", [id, plan]);
    await ensure(id);
    expect((await reserve(id)).rows).toBe(200);
    expect(await grants(id)).toEqual([{ plan, rows_total: 3000 }]);
  });
  it("OFF-created subjects can first claim on ON, but exhausted grants never refill", async () => {
    await toggle(false);
    const id = await ensure();
    await toggle(true); await ensure(id);
    const reservation = await reserve(id);
    await db.query("select public.settle_export_rows($1,200)", [reservation.usage]);
    await toggle(false); await ensure(id);
    await toggle(true); await ensure(id);
    expect(await grants(id)).toEqual([{ plan: "free", rows_total: 200 }]);
    expect((await reserve(id)).rows).toBe(0);
  });
  it("retains canonical alias exclusion", async () => {
    const canonical = await ensure();
    await toggle(false);
    const alias = await ensure();
    const customer = await db.query<{ id: string }>("insert into public.billing_customers(email_identity_hmac,canonical_subject_id) values($1,$2) returning id", ["b".repeat(64), canonical]);
    await db.query("insert into public.billing_customer_subjects(customer_id,billing_subject_id,verification_state,link_source,verified_at) values($1,$2,'verified','magic_link',now())", [customer.rows[0].id, alias]);
    await toggle(true); await ensure(alias);
    expect(await grants(alias)).toEqual([]);
  });
  it("does not top up or reset a historical 100-row Free grant", async () => {
    await toggle(false);
    const id = await ensure();
    await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values($1,'free',100)", [id]);
    await toggle(true); await ensure(id);
    expect(await grants(id)).toEqual([{ plan: "free", rows_total: 100 }]);
  });
  it("denies anonymous/authenticated flag writes and RPC execution", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      try {
        await expect(toggle(false)).rejects.toThrow(/permission denied/);
        await expect(ensure()).rejects.toThrow(/permission denied/);
      } finally { await db.exec("reset role"); }
    }
    await db.exec("set role service_role");
    try { await toggle(false); expect(await grants(await ensure())).toEqual([]); }
    finally { await db.exec("reset role"); }
  });
  it("missing or unreadable configuration fails closed while paid rows still reserve", async () => {
    await db.exec("alter table public.site_feature_flags rename to unavailable_feature_flags");
    try {
      const id = await ensure();
      expect(await grants(id)).toEqual([]);
      await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values($1,'starter',3000)", [id]);
      expect((await reserve(id)).rows).toBe(200);
    } finally { await db.exec("alter table public.unavailable_feature_flags rename to site_feature_flags"); }
  });
});
