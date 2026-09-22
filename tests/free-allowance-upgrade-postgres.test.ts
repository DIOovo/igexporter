import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const migrations = [
  "001_payment_loop", "002_billing_customer_identity", "003_billing_recovery",
  "004_resumable_export_jobs", "005_export_job_diagnostics", "006_reduce_free_rows",
  "007_follower_tracker", "008_following_viewer", "009_follower_tracker_profile_metadata",
  "010_grant_level_entitlements", "011_restore_free_500_rows",
];

async function apply(db: PGlite, index: number) {
  await db.exec(await readFile(new URL(`../supabase/migrations/${migrations[index]}.sql`, import.meta.url), "utf8"));
}

async function database() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (let index = 0; index < 10; index += 1) await apply(db, index);
  return db;
}

async function subject(db: PGlite) {
  const id = randomUUID();
  await db.query("select public.ensure_billing_subject($1)", [id]);
  return id;
}

async function balance(db: PGlite, id: string) {
  const result = await db.query<{ total_rows: number; remaining_rows: number }>(
    "select * from public.billing_row_balance($1)", [id],
  );
  return result.rows[0];
}

async function spend(db: PGlite, id: string, rows: number) {
  const usageId = randomUUID();
  const reservation = await db.query<{ reserved_rows: number }>(
    "select * from public.reserve_export_rows($1,$2,$3)", [id, rows, usageId],
  );
  expect(reservation.rows[0].reserved_rows).toBe(rows);
  await db.query("select public.settle_export_rows($1,$2)", [usageId, rows]);
  return usageId;
}

describe("Free lifetime allowance 100 → 500 in isolated PostgreSQL", () => {
  it("creates 500 for a new subject and does not duplicate it on repeated ensure", async () => {
    const db = await database();
    try {
      await apply(db, 10);
      const id = await subject(db);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      await db.query("select public.ensure_billing_subject($1)", [id]);
      const grants = await db.query<{ rows_total: number; billing_period_end: string | null }>(
        "select rows_total,billing_period_end from public.entitlement_grants where billing_subject_id=$1 and plan='free'", [id],
      );
      expect(grants.rows).toEqual([{ rows_total: 500, billing_period_end: null }]);
    } finally { await db.close(); }
  });

  it("upgrades old Free 100 with zero usage to exactly 500", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 100 });
      await apply(db, 10);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      await apply(db, 10);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      const audit = await db.query<{ previous_rows_total: number }>(
        "select previous_rows_total from public.free_allowance_upgrade_audit where billing_subject_id=$1", [id],
      );
      expect(audit.rows).toEqual([{ previous_rows_total: 100 }]);
    } finally { await db.close(); }
  });

  it("preserves 80 already consumed rows on the same Free grant", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      const grantBefore = await db.query<{ id: string }>(
        "select id from public.entitlement_grants where billing_subject_id=$1 and plan='free'", [id],
      );
      const usageId = await spend(db, id, 80);
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 20 });
      await apply(db, 10);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 420 });
      const allocation = await db.query<{ grant_id: string; rows_consumed: number }>(
        "select grant_id,rows_consumed from public.entitlement_usage_allocations where usage_id=$1", [usageId],
      );
      expect(allocation.rows).toEqual([{ grant_id: grantBefore.rows[0].id, rows_consumed: 80 }]);
    } finally { await db.close(); }
  });

  it("does not top up a historical Free 500 grant or add another 400 on rerun", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      await db.query("update public.entitlement_grants set rows_total=500 where billing_subject_id=$1 and plan='free'", [id]);
      await apply(db, 10);
      await apply(db, 10);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      const audit = await db.query("select 1 from public.free_allowance_upgrade_audit where billing_subject_id=$1", [id]);
      expect(audit.rows).toHaveLength(0);
    } finally { await db.close(); }
  });

  it("heals a late legacy Free 100 row on the next ensure call", async () => {
    const db = await database();
    try {
      await apply(db, 10);
      const id = await subject(db);
      await db.query("update public.entitlement_grants set rows_total=100 where billing_subject_id=$1 and plan='free'", [id]);
      await db.query("select public.ensure_billing_subject($1)", [id]);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      const audit = await db.query<{ previous_rows_total: number }>(
        "select previous_rows_total from public.free_allowance_upgrade_audit where billing_subject_id=$1", [id],
      );
      expect(audit.rows).toEqual([{ previous_rows_total: 100 }]);
    } finally { await db.close(); }
  });

  it("keeps paid Advanced separate while retaining additive Free 500", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values ($1,'scale',8000)", [id]);
      await apply(db, 10);
      expect(await balance(db, id)).toEqual({ total_rows: 8500, remaining_rows: 8500 });
    } finally { await db.close(); }
  });

  it("shares the same 500-row Free grant across export and Following Viewer usage", async () => {
    const db = await database();
    try {
      await apply(db, 10);
      const id = await subject(db);
      await spend(db, id, 300); // Follower Export uses reserve/settle.
      await spend(db, id, 200); // Following Viewer calls the same RPCs.
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 0 });
      const grants = await db.query("select id from public.entitlement_grants where billing_subject_id=$1 and plan='free'", [id]);
      expect(grants.rows).toHaveLength(1);
    } finally { await db.close(); }
  });

  it("does not charge Free rows for a Follower Tracker profile snapshot", async () => {
    const db = await database();
    try {
      await apply(db, 10);
      const id = await subject(db);
      const account = await db.query<{ id: string }>(
        "insert into public.tracked_accounts(billing_subject_id,instagram_handle) values ($1,'demo') returning id", [id],
      );
      await db.query(
        "insert into public.follower_snapshots(tracked_account_id,followers_count) values ($1,443)",
        [account.rows[0].id],
      );
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      expect((await db.query("select id from public.entitlement_usage where billing_subject_id=$1", [id])).rows).toHaveLength(0);
    } finally { await db.close(); }
  });

  it("preserves upgraded Free usage and audit through a verified identity merge", async () => {
    const db = await database();
    try {
      const source = await subject(db);
      const target = await subject(db);
      await spend(db, source, 80);
      await apply(db, 10);
      const customer = await db.query<{ id: string }>(
        "insert into public.billing_customers(email_identity_hmac,canonical_subject_id) values ($1,$2) returning id",
        ["b".repeat(64), target],
      );
      await db.query(
        `insert into public.billing_customer_subjects(customer_id,billing_subject_id,verification_state,link_source,verified_at)
         values ($1,$2,'verified','magic_link',now())`, [customer.rows[0].id, target],
      );
      expect((await db.query<{ merge_billing_subject: boolean }>(
        "select public.merge_billing_subject($1,$2)", [source, target],
      )).rows[0].merge_billing_subject).toBe(true);
      expect(await balance(db, target)).toEqual({ total_rows: 500, remaining_rows: 420 });
      expect((await db.query("select grant_id from public.free_allowance_upgrade_audit")).rows).toHaveLength(2);
    } finally { await db.close(); }
  });
});
