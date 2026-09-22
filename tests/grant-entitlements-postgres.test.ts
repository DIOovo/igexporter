import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const names = [
  "payment_loop", "billing_customer_identity", "billing_recovery",
  "resumable_export_jobs", "export_job_diagnostics", "reduce_free_rows",
  "follower_tracker", "following_viewer", "follower_tracker_profile_metadata",
  "grant_level_entitlements",
];

async function migrate(db: PGlite, through = 10) {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (let index = 0; index < through; index += 1) {
    const name = `${String(index + 1).padStart(3, "0")}_${names[index]}.sql`;
    await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
  }
}

async function subject(db: PGlite) {
  const id = randomUUID();
  await db.query("select public.ensure_billing_subject($1)", [id]);
  return id;
}

async function grant(db: PGlite, subjectId: string, plan: string, rows: number, end: string | null) {
  const result = await db.query<{ id: string }>(
    `insert into public.entitlement_grants(billing_subject_id,plan,rows_total,billing_period_start,billing_period_end)
     values ($1,$2,$3,case when $4::timestamptz < now() then $4::timestamptz-interval '1 month' else now()-interval '1 day' end,$4) returning id`,
    [subjectId, plan, rows, end],
  );
  return result.rows[0].id;
}

async function reserve(db: PGlite, subjectId: string, rows: number) {
  const usageId = randomUUID();
  const result = await db.query<{ reserved_rows: number; remaining_rows: number }>(
    "select * from public.reserve_export_rows($1,$2,$3)", [subjectId, rows, usageId],
  );
  return { usageId, ...result.rows[0] };
}

async function allocations(db: PGlite, usageId: string) {
  const result = await db.query<{ plan: string; rows_reserved: number; rows_consumed: number }>(
    `select g.plan,a.rows_reserved,a.rows_consumed from public.entitlement_usage_allocations a
     join public.entitlement_grants g on g.id=a.grant_id
     where a.usage_id=$1 order by a.allocation_order`, [usageId],
  );
  return result.rows;
}

async function balance(db: PGlite, subjectId: string) {
  const result = await db.query<{ total_rows: number; remaining_rows: number }>(
    "select * from public.billing_row_balance($1)", [subjectId],
  );
  return result.rows[0];
}

describe("grant-level accounting in isolated PostgreSQL", () => {
  let db: PGlite;
  beforeAll(async () => { db = new PGlite(); await migrate(db); }, 30_000);
  afterAll(async () => { await db.close(); });

  it("uses Pro before Advanced and does not charge Advanced when Pro expires", async () => {
    const id = await subject(db);
    const pro = await grant(db, id, "subscription", 8000, "2027-01-01");
    await grant(db, id, "scale", 8000, "2028-01-01");
    const usage = await reserve(db, id, 6000);
    expect(await allocations(db, usage.usageId)).toMatchObject([{ plan: "subscription", rows_reserved: 6000 }]);
    await db.query("select public.settle_export_rows($1,6000)", [usage.usageId]);
    expect((await balance(db, id)).remaining_rows).toBe(10100);
    await db.query("update public.entitlement_grants set billing_period_end=now()-interval '1 hour' where id=$1", [pro]);
    expect(await balance(db, id)).toEqual({ total_rows: 8100, remaining_rows: 8100 });
  });

  it("crosses Pro/Starter grants and settles in original allocation order", async () => {
    const id = await subject(db);
    await grant(db, id, "subscription", 500, "2027-01-01");
    await grant(db, id, "starter", 3000, "2028-01-01");
    const usage = await reserve(db, id, 1000);
    expect(await allocations(db, usage.usageId)).toMatchObject([
      { plan: "subscription", rows_reserved: 500 }, { plan: "starter", rows_reserved: 500 },
    ]);
    await db.query("select public.settle_export_rows($1,700)", [usage.usageId]);
    expect(await allocations(db, usage.usageId)).toMatchObject([
      { rows_consumed: 500 }, { rows_consumed: 200 },
    ]);
    expect((await balance(db, id)).remaining_rows).toBe(2900);
  });

  it("uses earlier-ending subscription grants first and supports release", async () => {
    const id = await subject(db);
    await grant(db, id, "subscription", 2000, "2027-01-01");
    await grant(db, id, "subscription", 8000, "2027-02-01");
    const usage = await reserve(db, id, 3000);
    expect((await allocations(db, usage.usageId)).map((row) => row.rows_reserved)).toEqual([2000, 1000]);
    await db.query("select public.release_export_rows($1)", [usage.usageId]);
    expect((await balance(db, id)).remaining_rows).toBe(10100);
  });

  it("keeps legacy one-time grants permanent, excludes expired grants, and renews Pro", async () => {
    const id = await subject(db);
    await grant(db, id, "starter", 3000, null);
    await grant(db, id, "starter", 3000, "2025-01-01");
    await grant(db, id, "subscription", 8000, "2025-01-01");
    await grant(db, id, "subscription", 8000, "2027-01-01");
    const usage = await reserve(db, id, 8000);
    expect(await allocations(db, usage.usageId)).toMatchObject([{ plan: "subscription", rows_reserved: 8000 }]);
    await db.query("select public.settle_export_rows($1,8000)", [usage.usageId]);
    expect(await balance(db, id)).toEqual({ total_rows: 11100, remaining_rows: 3100 });
  });

  it("does not oversell when two reservations arrive together", async () => {
    const id = await subject(db);
    await grant(db, id, "subscription", 500, "2027-01-01");
    const usages = await Promise.all([reserve(db, id, 400), reserve(db, id, 400)]);
    expect(usages.reduce((sum, usage) => sum + usage.reserved_rows, 0)).toBe(600);
    expect((await balance(db, id)).remaining_rows).toBe(0);
  });

  it("applies a one-time refund only to its source grant", async () => {
    const id = await subject(db);
    await grant(db, id, "subscription", 8000, "2027-01-01");
    const checkoutId = randomUUID();
    const orderId = randomUUID();
    await db.query(
      "insert into public.checkout_references(id,billing_subject_id,product_key,mode) values ($1,$2,'starter','prod')",
      [checkoutId, id],
    );
    await db.query(
      `insert into public.orders(id,provider,provider_order_id,checkout_reference_id,billing_subject_id,
        product_key,billing_type,status,currency,amount)
       values ($1,'waffo','refund-test-order',$2,$3,'starter','one_time','completed','USD','19.00')`,
      [orderId, checkoutId, id],
    );
    await db.query(
      "insert into public.entitlement_grants(billing_subject_id,plan,rows_total,source_order_id) values ($1,'starter',3000,$2)",
      [id, orderId],
    );
    expect((await balance(db, id)).remaining_rows).toBe(11100);
    expect((await db.query<{ record_refund_adjustment: boolean }>(
      "select public.record_refund_adjustment($1,$2,'refund-test-order',3000)", [id, orderId],
    )).rows[0].record_refund_adjustment).toBe(true);
    expect((await balance(db, id)).remaining_rows).toBe(8100);
    expect((await db.query<{ record_refund_adjustment: boolean }>(
      "select public.record_refund_adjustment($1,$2,'refund-test-order',3000)", [id, orderId],
    )).rows[0].record_refund_adjustment).toBe(false);
    const usage = await reserve(db, id, 1000);
    expect(await allocations(db, usage.usageId)).toMatchObject([{ plan: "subscription", rows_reserved: 1000 }]);
  });

  it("keeps historical Free consumption attached through a verified identity merge", async () => {
    const source = await subject(db);
    const target = await subject(db);
    const used = await reserve(db, source, 40);
    await db.query("select public.settle_export_rows($1,40)", [used.usageId]);
    const customer = await db.query<{ id: string }>(
      "insert into public.billing_customers(email_identity_hmac,canonical_subject_id) values ($1,$2) returning id",
      ["a".repeat(64), target],
    );
    await db.query(
      `insert into public.billing_customer_subjects(customer_id,billing_subject_id,verification_state,link_source,verified_at)
       values ($1,$2,'verified','magic_link',now())`, [customer.rows[0].id, target],
    );
    expect((await db.query<{ merge_billing_subject: boolean }>(
      "select public.merge_billing_subject($1,$2)", [source, target],
    )).rows[0].merge_billing_subject).toBe(true);
    expect(await balance(db, target)).toEqual({ total_rows: 100, remaining_rows: 60 });
  });

  it("backfills old usage without changing the visible balance and audits ambiguity", async () => {
    const legacy = new PGlite();
    try {
      await migrate(legacy, 9);
      const id = await subject(legacy);
      await grant(legacy, id, "subscription", 8000, "2027-01-01");
      await grant(legacy, id, "scale", 8000, "2028-01-01");
      const usage = await reserve(legacy, id, 6000);
      await legacy.query("select public.settle_export_rows($1,6000)", [usage.usageId]);
      await legacy.exec(await readFile(new URL("../supabase/migrations/010_grant_level_entitlements.sql", import.meta.url), "utf8"));
      expect((await balance(legacy, id)).remaining_rows).toBe(10100);
      const audit = await legacy.query<{ eligible_grants: number }>(
        "select eligible_grants from public.entitlement_allocation_backfill_audit where usage_id=$1", [usage.usageId],
      );
      expect(audit.rows[0].eligible_grants).toBe(3);
    } finally { await legacy.close(); }
  }, 30_000);
});
