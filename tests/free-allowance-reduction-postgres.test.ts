import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const migrations = [
  "001_payment_loop", "002_billing_customer_identity", "003_billing_recovery",
  "004_resumable_export_jobs", "005_export_job_diagnostics", "006_reduce_free_rows",
  "007_follower_tracker", "008_following_viewer", "009_follower_tracker_profile_metadata",
  "010_grant_level_entitlements", "011_restore_free_500_rows", "012_scale_pack",
  "013_pro_49", "014_daily_export_ip_limit", "015_unfollower_tracker",
  "016_tracking_entitlements", "017_reduce_free_rows_to_100",
];

// A database at the deployed production state before 017 has 001–016 applied.
const PRE_017 = 16;

async function apply(db: PGlite, index: number) {
  await db.exec(await readFile(new URL(`../supabase/migrations/${migrations[index]}.sql`, import.meta.url), "utf8"));
}

async function database(count = migrations.length) {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (let index = 0; index < count; index += 1) await apply(db, index);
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

async function freeGrantCount(db: PGlite, id: string) {
  const grants = await db.query<{ count: number }>(
    "select count(*)::int count from public.entitlement_grants where billing_subject_id=$1 and plan='free'", [id],
  );
  return grants.rows[0].count;
}

describe("Free lifetime allowance 500 → 100 in isolated PostgreSQL", () => {
  it("gives a new subject 100 rows and does not duplicate the Free grant on repeated ensure", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 100 });
      await db.query("select public.ensure_billing_subject($1)", [id]);
      const grants = await db.query<{ rows_total: number; billing_period_end: string | null }>(
        "select rows_total,billing_period_end from public.entitlement_grants where billing_subject_id=$1 and plan='free'", [id],
      );
      expect(grants.rows).toEqual([{ rows_total: 100, billing_period_end: null }]);
    } finally { await db.close(); }
  });

  it("preserves a legacy Free 500 grant with zero usage", async () => {
    const db = await database(PRE_017);
    try {
      const id = await subject(db);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      await apply(db, 16);
      await db.query("select public.ensure_billing_subject($1)", [id]);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 500 });
      const grants = await db.query<{ rows_total: number }>(
        "select rows_total from public.entitlement_grants where billing_subject_id=$1 and plan='free'", [id],
      );
      expect(grants.rows).toEqual([{ rows_total: 500 }]);
    } finally { await db.close(); }
  });

  it("preserves a partially consumed legacy Free grant at 300 remaining rows", async () => {
    const db = await database(PRE_017);
    try {
      const id = await subject(db);
      await spend(db, id, 200);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 300 });
      await apply(db, 16);
      await db.query("select public.ensure_billing_subject($1)", [id]);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 300 });
      expect(await freeGrantCount(db, id)).toBe(1);
    } finally { await db.close(); }
  });

  it("does not re-grant Free rows to a legacy subject that exhausted its allowance", async () => {
    const db = await database(PRE_017);
    try {
      const id = await subject(db);
      await spend(db, id, 500);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 0 });
      await apply(db, 16);
      await db.query("select public.ensure_billing_subject($1)", [id]);
      expect(await balance(db, id)).toEqual({ total_rows: 500, remaining_rows: 0 });
      expect(await freeGrantCount(db, id)).toBe(1);
      const usageId = randomUUID();
      const reservation = await db.query<{ reserved_rows: number }>(
        "select * from public.reserve_export_rows($1,10,$2)", [id, usageId],
      );
      expect(reservation.rows[0].reserved_rows).toBe(0);
    } finally { await db.close(); }
  });

  it("caps a new subject at 100 cumulative successfully exported rows", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      await spend(db, id, 100);
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 0 });
      const usageId = randomUUID();
      const reservation = await db.query<{ reserved_rows: number }>(
        "select * from public.reserve_export_rows($1,50,$2)", [id, usageId],
      );
      expect(reservation.rows[0].reserved_rows).toBe(0);
    } finally { await db.close(); }
  });

  it("shares the same 100-row Free grant across Follower Export and Following Viewer usage", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      await spend(db, id, 60); // Follower Export uses reserve/settle.
      await spend(db, id, 40); // Following Viewer calls the same RPCs.
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 0 });
      expect(await freeGrantCount(db, id)).toBe(1);
    } finally { await db.close(); }
  });

  it("releases a cancelled reservation without consuming the Free allowance", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      const usageId = randomUUID();
      const reservation = await db.query<{ reserved_rows: number }>(
        "select * from public.reserve_export_rows($1,30,$2)", [id, usageId],
      );
      expect(reservation.rows[0].reserved_rows).toBe(30);
      await db.query("select public.release_export_rows($1)", [usageId]);
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 100 });
      await spend(db, id, 100);
      expect(await balance(db, id)).toEqual({ total_rows: 100, remaining_rows: 0 });
    } finally { await db.close(); }
  });

  it("removes the legacy heal-to-500 from later ensure calls", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      await db.query("update public.entitlement_grants set rows_total=200 where billing_subject_id=$1 and plan='free'", [id]);
      await db.query("select public.ensure_billing_subject($1)", [id]);
      expect(await balance(db, id)).toEqual({ total_rows: 200, remaining_rows: 200 });
      const audit = await db.query("select 1 from public.free_allowance_upgrade_audit where billing_subject_id=$1", [id]);
      expect(audit.rows).toHaveLength(0);
    } finally { await db.close(); }
  });

  it("keeps paid grants additive alongside the Free 100 allowance", async () => {
    const db = await database();
    try {
      const id = await subject(db);
      await db.query("insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values ($1,'starter',3000)", [id]);
      expect(await balance(db, id)).toEqual({ total_rows: 3100, remaining_rows: 3100 });
    } finally { await db.close(); }
  });

  it("never grants Free rows to a verified canonical alias subject", async () => {
    const db = await database();
    try {
      const target = await subject(db);
      const alias = randomUUID();
      await db.query("insert into public.billing_subjects (id) values ($1)", [alias]);
      const customer = await db.query<{ id: string }>(
        "insert into public.billing_customers(email_identity_hmac,canonical_subject_id) values ($1,$2) returning id",
        ["a".repeat(64), target],
      );
      await db.query(
        `insert into public.billing_customer_subjects(customer_id,billing_subject_id,verification_state,link_source,verified_at)
         values ($1,$2,'verified','magic_link',now())`, [customer.rows[0].id, alias],
      );
      await db.query("select public.ensure_billing_subject($1)", [alias]);
      expect(await freeGrantCount(db, alias)).toBe(0);
    } finally { await db.close(); }
  });
});
