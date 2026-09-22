import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const migrations = [
  "001_payment_loop", "002_billing_customer_identity", "003_billing_recovery",
  "004_resumable_export_jobs", "005_export_job_diagnostics", "006_reduce_free_rows",
  "007_follower_tracker", "008_following_viewer", "009_follower_tracker_profile_metadata",
  "010_grant_level_entitlements", "011_restore_free_500_rows", "012_scale_pack",
];

async function database() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const migration of migrations) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${migration}.sql`, import.meta.url), "utf8"));
  }
  return db;
}

async function balance(db: PGlite, subjectId: string) {
  const result = await db.query<{ total_rows: number; remaining_rows: number }>(
    "select * from public.billing_row_balance($1)", [subjectId],
  );
  return result.rows[0];
}

async function setupOrder(db: PGlite, subjectId: string, plan: "scale" | "scale_pack") {
  const checkoutId = randomUUID();
  await db.query("insert into public.checkout_references(id,billing_subject_id,product_key,mode) values($1,$2,$3,'prod')", [checkoutId, subjectId, plan]);
  const order = await db.query<{ id: string }>(
    `insert into public.orders(provider,provider_order_id,checkout_reference_id,billing_subject_id,product_key,billing_type,status,currency,amount)
     values('waffo',$1,$2,$3,$4,'one_time','completed','USD',$5) returning id`,
    [`order:${checkoutId}`, checkoutId, subjectId, plan, plan === "scale" ? "39.00" : "149.00"],
  );
  return { id: order.rows[0].id, providerOrderId: `order:${checkoutId}` };
}

describe("Scale $149 migration in isolated PostgreSQL", () => {
  it("applies all migrations and keeps old Advanced separate from new Scale", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      const advanced = await setupOrder(db, subjectId, "scale");
      const scale = await setupOrder(db, subjectId, "scale_pack");
      const advancedGrant = await db.query<{ grant_entitlement_rows: boolean }>(
        "select public.grant_entitlement_rows($1,'scale',8000,$2,$3,null,null)",
        [subjectId, `order:${advanced.providerOrderId}`, advanced.id],
      );
      expect(advancedGrant.rows[0].grant_entitlement_rows).toBe(true);
      const scaleArgs = [subjectId, `order:${scale.providerOrderId}`, scale.id, "2026-09-22T00:00:00Z", "2027-09-22T00:00:00Z"];
      const grant = await db.query<{ grant_entitlement_rows: boolean }>(
        "select public.grant_entitlement_rows($1,'scale_pack',50000,$2,$3,$4,$5)", scaleArgs,
      );
      expect(grant.rows[0].grant_entitlement_rows).toBe(true);
      const replay = await db.query<{ grant_entitlement_rows: boolean }>(
        "select public.grant_entitlement_rows($1,'scale_pack',50000,$2,$3,$4,$5)", scaleArgs,
      );
      expect(replay.rows[0].grant_entitlement_rows).toBe(false);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 58_500, remaining_rows: 58_500 });
      expect((await db.query("select id from public.entitlement_grants where billing_subject_id=$1 and plan='scale_pack'", [subjectId])).rows).toHaveLength(1);
      await db.query("select public.record_refund_adjustment($1,$2,$3,50000)", [subjectId, scale.id, scale.providerOrderId]);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 8_500, remaining_rows: 8_500 });
    } finally { await db.close(); }
  });

  it("shares Scale rows across export and Following Viewer, then refunds only Scale", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      const order = await setupOrder(db, subjectId, "scale_pack");
      await db.query("select public.grant_entitlement_rows($1,'scale_pack',50000,$2,$3,now(),now()+interval '12 months')", [subjectId, `order:${order.providerOrderId}`, order.id]);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 50_500, remaining_rows: 50_500 });
      for (const rows of [300, 200]) {
        const usageId = randomUUID();
        const reserved = await db.query<{ reserved_rows: number }>("select * from public.reserve_export_rows($1,$2,$3)", [subjectId, rows, usageId]);
        expect(reserved.rows[0].reserved_rows).toBe(rows);
        await db.query("select public.settle_export_rows($1,$2)", [usageId, rows]);
      }
      expect(await balance(db, subjectId)).toEqual({ total_rows: 50_500, remaining_rows: 50_000 });
      const refund = await db.query<{ record_refund_adjustment: boolean }>(
        "select public.record_refund_adjustment($1,$2,$3,50000)", [subjectId, order.id, order.providerOrderId],
      );
      expect(refund.rows[0].record_refund_adjustment).toBe(true);
      expect(await balance(db, subjectId)).toEqual({ total_rows: 500, remaining_rows: 500 });
      const replay = await db.query<{ record_refund_adjustment: boolean }>(
        "select public.record_refund_adjustment($1,$2,$3,50000)", [subjectId, order.id, order.providerOrderId],
      );
      expect(replay.rows[0].record_refund_adjustment).toBe(false);
    } finally { await db.close(); }
  });

  it("requires a dated Scale grant and excludes expired Scale rows", async () => {
    const db = await database();
    try {
      const subjectId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectId]);
      const order = await setupOrder(db, subjectId, "scale_pack");
      await expect(db.query(
        "select public.grant_entitlement_rows($1,'scale_pack',50000,$2,$3,null,null)",
        [subjectId, `order:${order.providerOrderId}`, order.id],
      )).rejects.toThrow("Scale grant requires a verified 12-month period");
      await db.query(
        "select public.grant_entitlement_rows($1,'scale_pack',50000,$2,$3,now()-interval '13 months',now()-interval '1 month')",
        [subjectId, `order:${order.providerOrderId}`, order.id],
      );
      expect(await balance(db, subjectId)).toEqual({ total_rows: 500, remaining_rows: 500 });
    } finally { await db.close(); }
  });
});
