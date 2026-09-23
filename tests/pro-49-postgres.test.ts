import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const migrations = [
  "001_payment_loop", "002_billing_customer_identity", "003_billing_recovery",
  "004_resumable_export_jobs", "005_export_job_diagnostics", "006_reduce_free_rows",
  "007_follower_tracker", "008_following_viewer", "009_follower_tracker_profile_metadata",
  "010_grant_level_entitlements", "011_restore_free_500_rows", "012_scale_pack", "013_pro_49",
];

async function database() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const name of migrations) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8"));
  }
  return db;
}

async function balance(db: PGlite, subjectId: string) {
  const result = await db.query<{ total_rows: number; remaining_rows: number }>(
    "select * from public.billing_row_balance($1)", [subjectId],
  );
  return result.rows[0];
}

describe("Pro $49 migration in isolated PostgreSQL", () => {
  it("applies all 13 migrations and supports distinct legacy/new subscription keys", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      const checkoutId = randomUUID();
      await db.query("insert into public.checkout_references(id,billing_subject_id,product_key,mode) values($1,$2,'pro_49','prod')", [checkoutId, subjectId]);
      await db.query("insert into public.subscriptions(provider,provider_subscription_id,billing_subject_id,product_key,status) values('waffo','ORD_new',$1,'pro_49','active')", [subjectId]);
      expect((await db.query("select product_key from public.subscriptions where provider_subscription_id='ORD_new'")).rows)
        .toEqual([{ product_key: "pro_49" }]);
    } finally { await db.close(); }
  });

  it("uses a 17K delta without moving 3K of prior allocations", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      const checkoutId = randomUUID();
      await db.query("insert into public.checkout_references(id,billing_subject_id,product_key,mode) values($1,$2,'subscription','prod')", [checkoutId, subjectId]);
      const order = await db.query<{ id: string }>(
        `insert into public.orders(provider,provider_order_id,checkout_reference_id,billing_subject_id,product_key,billing_type,status,currency,amount)
         values('waffo','ORD_legacy',$1,$2,'subscription','monthly','active','USD','29.00') returning id`,
        [checkoutId, subjectId],
      );
      const start = new Date(Date.now() - 24 * 60 * 60 * 1_000).toISOString();
      const end = new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString();
      await db.query("select public.grant_entitlement_rows($1,'subscription',8000,$2,$3,$4,$5)", [subjectId, "subscription:ORD_legacy:current", order.rows[0].id, start, end]);
      const usageId = randomUUID();
      await db.query("select * from public.reserve_export_rows($1,3000,$2)", [subjectId, usageId]);
      await db.query("select public.settle_export_rows($1,3000)", [usageId]);
      const before = await db.query("select grant_id,rows_consumed from public.entitlement_usage_allocations where usage_id=$1", [usageId]);
      await db.query("select public.grant_entitlement_rows($1,'pro_49',17000,$2,$3,$4,$5)", [subjectId, "subscription-change:ORD_legacy:pro_49:current", order.rows[0].id, start, end]);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 25_500, remaining_rows: 22_500 });
      expect((await db.query("select grant_id,rows_consumed from public.entitlement_usage_allocations where usage_id=$1", [usageId])).rows)
        .toEqual(before.rows);
      const restOfLegacy = randomUUID();
      await db.query("select * from public.reserve_export_rows($1,5000,$2)", [subjectId, restOfLegacy]);
      await db.query("select public.settle_export_rows($1,5000)", [restOfLegacy]);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 25_500, remaining_rows: 17_500 });
    } finally { await db.close(); }
  });

  it("closes only an overlapping Legacy period when verified plan change starts a new period", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      const checkoutId = randomUUID();
      await db.query("insert into public.checkout_references(id,billing_subject_id,product_key,mode) values($1,$2,'subscription','prod')", [checkoutId, subjectId]);
      const order = await db.query<{ id: string }>(
        `insert into public.orders(provider,provider_order_id,checkout_reference_id,billing_subject_id,product_key,billing_type,status,currency,amount)
         values('waffo','ORD_period_change',$1,$2,'subscription','monthly','active','USD','29.00') returning id`,
        [checkoutId, subjectId],
      );
      const legacyStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1_000).toISOString();
      const newStart = new Date().toISOString();
      const newEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString();
      await db.query("select public.grant_entitlement_rows($1,'subscription',8000,'legacy-period',$2,$3,$4)", [subjectId, order.rows[0].id, legacyStart, newEnd]);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 8_500, remaining_rows: 8_500 });
      await db.query("select public.close_legacy_subscription_period($1,'ORD_period_change',$2)", [subjectId, newStart]);
      await db.query("select public.grant_entitlement_rows($1,'pro_49',25000,'new-period',$2,$3,$4)", [subjectId, order.rows[0].id, newStart, newEnd]);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 25_500, remaining_rows: 25_500 });
      expect((await db.query("select id from public.entitlement_grants where provider_grant_key='legacy-period'")).rows).toHaveLength(1);
      expect((await db.query("select grant_id from public.entitlement_usage_allocations where grant_id=(select id from public.entitlement_grants where provider_grant_key='legacy-period')")).rows).toHaveLength(0);
    } finally { await db.close(); }
  });

  it("spends expiring pro_49 before one-time Scale", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total,billing_period_start,billing_period_end) values($1,'scale_pack',50000,now()-interval '1 day',now()+interval '1 year')", [subjectId]);
      await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total,billing_period_start,billing_period_end) values($1,'pro_49',25000,now()-interval '1 day',now()+interval '1 month')", [subjectId]);
      const usageId = randomUUID();
      await db.query("select * from public.reserve_export_rows($1,1000,$2)", [subjectId, usageId]);
      const allocated = await db.query<{ plan: string }>(
        "select g.plan from public.entitlement_usage_allocations a join public.entitlement_grants g on g.id=a.grant_id where a.usage_id=$1",
        [usageId],
      );
      expect(allocated.rows).toEqual([{ plan: "pro_49" }]);
    } finally { await db.close(); }
  });
});
