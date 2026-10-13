import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

async function database() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  const files = (await readdir(new URL("../supabase/migrations", import.meta.url)))
    .filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  return db;
}

async function grant(db: PGlite, subjectId: string, plan: "tracking_pro" | "tracking_plus", capacity: number) {
  await db.query("select public.ensure_billing_subject($1)", [subjectId]);
  return db.query(
    "select public.grant_tracking_entitlement($1,$2,'active',$3,'monthly','support',$4,null,null,null)",
    [subjectId, plan, capacity, `support:${subjectId}`],
  );
}

async function start(db: PGlite, subjectId: string, target: string, followers: number) {
  return db.query<{ result: Record<string, unknown> }>(`
    select public.start_tracking_snapshot($1,$2,$3,$4,null,null,$5,10000,200,3600,24) result
  `, [subjectId, randomUUID(), target, target, followers]);
}

async function status(db: PGlite, subjectId: string) {
  const result = await db.query<{ result: Record<string, unknown> }>(
    "select public.tracking_entitlement_status($1) result", [subjectId],
  );
  return result.rows[0].result;
}

async function reserveQuantity(db: PGlite, subjectId: string, target: string, followers: number) {
  return db.query(
    "select public.reserve_tracking_target_capacity($1,$2,$3,null,null,$4)",
    [subjectId, target, target, followers],
  );
}

describe("016 independent Tracking entitlements", () => {
  it("applies after production 015 and enforces capacity without touching Export rows", async () => {
    const db = await database();
    try {
      const exportOnly = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [exportOnly]);
      await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values($1,'starter',3000)", [exportOnly]);
      await expect(start(db, exportOnly, "export-only", 100)).rejects.toThrow(/paid tracking entitlement required/);
      expect((await db.query<{ remaining_rows: number }>("select remaining_rows from public.billing_row_balance($1)", [exportOnly])).rows[0].remaining_rows).toBe(3100);

      const subject = randomUUID();
      await grant(db, subject, "tracking_pro", 5_000);
      const before = await db.query<{ remaining_rows: number }>("select remaining_rows from public.billing_row_balance($1)", [subject]);
      expect(before.rows[0].remaining_rows).toBe(100);
      await start(db, subject, "a", 2_000);
      await start(db, subject, "b", 1_500);
      await start(db, subject, "c", 1_000);
      expect(await status(db, subject)).toMatchObject({ plan: "tracking_pro", capacity_limit: 5000, capacity_used: 4500 });
      await expect(start(db, subject, "d", 1_000)).rejects.toThrow(/tracking capacity exceeded/);
      expect((await db.query<{ remaining_rows: number }>("select remaining_rows from public.billing_row_balance($1)", [subject])).rows[0].remaining_rows).toBe(100);
      expect((await db.query<{ count: number }>("select count(*)::int count from public.entitlement_usage where billing_subject_id=$1", [subject])).rows[0].count).toBe(0);

      const targetB = await db.query<{ id: string }>("select id from public.unfollower_targets where instagram_user_id='b'");
      expect((await db.query<{ stopped: boolean }>("select public.stop_tracking_target($1,$2) stopped", [subject, targetB.rows[0].id])).rows[0].stopped).toBe(true);
      expect(await status(db, subject)).toMatchObject({ capacity_used: 3000 });
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.unfollower_targets where id=$1",
        [targetB.rows[0].id],
      )).rows[0].count).toBe(1);
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.unfollower_snapshots where target_id=$1",
        [targetB.rows[0].id],
      )).rows[0].count).toBeGreaterThan(0);
      await start(db, subject, "d", 1_000);
      expect(await status(db, subject)).toMatchObject({ capacity_used: 4000 });
    } finally { await db.close(); }
  }, 60_000);

  it("keeps repeated snapshots at one reservation and preserves grown targets as overage", async () => {
    const db = await database();
    try {
      const subject = randomUUID();
      await grant(db, subject, "tracking_pro", 5_000);
      await start(db, subject, "growth", 4_800);
      await start(db, subject, "growth", 5_300);
      expect(await status(db, subject)).toMatchObject({ capacity_used: 5300, capacity_overage: true });
      expect((await db.query<{ count: number }>("select count(*)::int count from public.tracking_subject_targets where billing_subject_id=$1 and status='active'", [subject])).rows[0].count).toBe(1);
      await expect(start(db, subject, "new-target", 1)).rejects.toThrow(/tracking capacity exceeded/);
    } finally { await db.close(); }
  }, 60_000);

  it("uses the same monitored capacity for paid quantity-history tracking", async () => {
    const db = await database();
    try {
      const subject = randomUUID();
      await grant(db, subject, "tracking_pro", 5_000);
      await db.query(
        "select public.reserve_tracking_target_capacity($1,$2,$3,null,null,$4)",
        [subject, "quantity-a", "quantity-a", 4_000],
      );
      await db.query(
        "select public.reserve_tracking_target_capacity($1,$2,$3,null,null,$4)",
        [subject, "quantity-a", "quantity-a", 4_200],
      );
      expect(await status(db, subject)).toMatchObject({ capacity_used: 4200 });
      await expect(db.query(
        "select public.reserve_tracking_target_capacity($1,$2,$3,null,null,$4)",
        [subject, "quantity-b", "quantity-b", 1_000],
      )).rejects.toThrow(/tracking capacity exceeded/);
    } finally { await db.close(); }
  }, 60_000);

  it("shares one cross-tool capacity pool and rejects additions above the plan limit", async () => {
    const db = await database();
    try {
      const subject = randomUUID();
      await grant(db, subject, "tracking_pro", 5_000);
      await reserveQuantity(db, subject, "cross-a", 2_000);
      await start(db, subject, "cross-b", 2_500);
      expect(await status(db, subject)).toMatchObject({ capacity_used: 4500 });
      await expect(reserveQuantity(db, subject, "cross-c", 1_000)).rejects.toThrow(/tracking capacity exceeded/);
      await expect(start(db, subject, "cross-d", 1_000)).rejects.toThrow(/tracking capacity exceeded/);
      expect(await status(db, subject)).toMatchObject({ capacity_used: 4500 });
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.daily_export_ip_usage",
      )).rows[0].count).toBe(0);
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.entitlement_usage where billing_subject_id=$1",
        [subject],
      )).rows[0].count).toBe(0);
    } finally { await db.close(); }
  }, 60_000);

  it("deduplicates the same stable target in both cross-tool directions", async () => {
    const db = await database();
    try {
      const followerFirst = randomUUID();
      await grant(db, followerFirst, "tracking_pro", 5_000);
      await reserveQuantity(db, followerFirst, "same-a", 2_000);
      await start(db, followerFirst, "same-a", 2_000);
      expect(await status(db, followerFirst)).toMatchObject({ capacity_used: 2000 });

      const unfollowerFirst = randomUUID();
      await grant(db, unfollowerFirst, "tracking_pro", 5_000);
      await start(db, unfollowerFirst, "same-b", 2_000);
      await reserveQuantity(db, unfollowerFirst, "same-b", 2_000);
      expect(await status(db, unfollowerFirst)).toMatchObject({ capacity_used: 2000 });

      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.tracking_subject_targets where billing_subject_id in ($1,$2) and status='active'",
        [followerFirst, unfollowerFirst],
      )).rows[0].count).toBe(2);
    } finally { await db.close(); }
  }, 60_000);

  it("preserves targets and history through natural-growth and plan-downgrade overage", async () => {
    const db = await database();
    try {
      const growth = randomUUID();
      await grant(db, growth, "tracking_pro", 5_000);
      await reserveQuantity(db, growth, "growth-a", 2_000);
      await start(db, growth, "growth-b", 2_500);
      await reserveQuantity(db, growth, "growth-a", 2_800);
      expect(await status(db, growth)).toMatchObject({ capacity_used: 5300, capacity_overage: true });
      await expect(start(db, growth, "growth-c", 1)).rejects.toThrow(/tracking capacity exceeded/);

      const downgrade = randomUUID();
      await grant(db, downgrade, "tracking_plus", 10_000);
      await reserveQuantity(db, downgrade, "downgrade", 8_000);
      await grant(db, downgrade, "tracking_pro", 5_000);
      expect(await status(db, downgrade)).toMatchObject({
        plan: "tracking_pro",
        capacity_limit: 5000,
        capacity_used: 8000,
        capacity_overage: true,
      });
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.tracking_subject_targets where billing_subject_id=$1 and status='active'",
        [downgrade],
      )).rows[0].count).toBe(1);
      await expect(reserveQuantity(db, downgrade, "downgrade-new", 1)).rejects.toThrow(/tracking capacity exceeded/);
    } finally { await db.close(); }
  }, 60_000);

  it("applies subject capacity even when a global target snapshot is shared", async () => {
    const db = await database();
    try {
      const plus = randomUUID();
      const pro = randomUUID();
      await grant(db, plus, "tracking_plus", 10_000);
      await grant(db, pro, "tracking_pro", 5_000);
      await start(db, plus, "shared-8000", 8_000);
      await expect(start(db, pro, "shared-8000", 8_000)).rejects.toThrow(/tracking capacity exceeded/);
      const free = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [free]);
      await expect(start(db, free, "shared-8000", 8_000)).rejects.toThrow(/paid tracking entitlement required/);
      expect(await status(db, plus)).toMatchObject({ capacity_used: 8000 });
      expect(await status(db, pro)).toMatchObject({ capacity_used: 0 });
      const exactPlus = randomUUID();
      await grant(db, exactPlus, "tracking_plus", 10_000);
      await expect(start(db, exactPlus, "exact-10000", 10_000)).resolves.toBeDefined();
      await expect(start(db, exactPlus, "too-large", 10_001)).rejects.toThrow(/exceeds supported capacity/);
    } finally { await db.close(); }
  }, 60_000);

  it("moves Tracking entitlement and active target ownership to the canonical subject on verified recovery", async () => {
    const db = await database();
    try {
      const canonical = randomUUID();
      const recoveredBrowser = randomUUID();
      const customer = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [canonical]);
      await grant(db, recoveredBrowser, "tracking_pro", 5_000);
      await start(db, recoveredBrowser, "recovered-target", 1_250);
      await db.query(
        "insert into public.billing_customers(id,email_identity_hmac,canonical_subject_id) values($1,$2,$3)",
        [customer, "a".repeat(64), canonical],
      );

      await db.query(
        `insert into public.billing_customer_subjects
          (customer_id,billing_subject_id,verification_state,link_source,verified_at)
         values($1,$2,'verified','magic_link',now())`,
        [customer, recoveredBrowser],
      );

      expect(await status(db, canonical)).toMatchObject({
        plan: "tracking_pro",
        capacity_limit: 5000,
        capacity_used: 1250,
      });
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.tracking_entitlements where billing_subject_id=$1",
        [recoveredBrowser],
      )).rows[0].count).toBe(0);
      expect((await db.query<{ count: number }>(
        "select count(*)::int count from public.tracking_subject_targets where billing_subject_id=$1 and status='active'",
        [canonical],
      )).rows[0].count).toBe(1);
    } finally { await db.close(); }
  }, 60_000);
});
