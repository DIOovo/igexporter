import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migrations = [
  "001_payment_loop", "002_billing_customer_identity", "003_billing_recovery",
  "004_resumable_export_jobs", "005_export_job_diagnostics", "006_reduce_free_rows",
  "007_follower_tracker", "008_following_viewer", "009_follower_tracker_profile_metadata",
  "010_grant_level_entitlements", "011_restore_free_500_rows", "012_scale_pack",
  "013_pro_49", "014_daily_export_ip_limit",
];

async function migrate(db: PGlite) {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const migration of migrations) {
    await db.exec(await readFile(
      new URL(`../supabase/migrations/${migration}.sql`, import.meta.url),
      "utf8",
    ));
  }
}

async function ensureSubject(db: PGlite): Promise<string> {
  const subjectId = randomUUID();
  await db.query("select public.ensure_billing_subject($1)", [subjectId]);
  return subjectId;
}

async function createJob(
  db: PGlite,
  subjectId: string,
  ipHash: string,
  requestedRows = 1,
) {
  const jobId = randomUUID();
  await db.query(
    "select public.create_export_job($1,$2,$3,$4,$5,$6,$7,$8)",
    [subjectId, jobId, randomUUID(), "example.user", requestedRows, 200, ipHash, 3600],
  );
  return jobId;
}

async function cancelJob(db: PGlite, subjectId: string, jobId: string) {
  await db.query("select public.cancel_export_job($1,$2,$3)", [jobId, subjectId, 86_400]);
}

async function dailyCount(db: PGlite, ipHash: string): Promise<number> {
  const result = await db.query<{ export_count: number }>(
    "select export_count from public.daily_export_ip_usage where ip_hash=$1 and usage_date=(timezone('UTC',now()))::date",
    [ipHash],
  );
  return result.rows[0]?.export_count ?? 0;
}

describe("daily export IP limit in isolated PostgreSQL", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await migrate(db);
  }, 30_000);

  afterAll(async () => db.close());

  it("allows three successful jobs, rejects the fourth, isolates IPs, and resets by UTC date", async () => {
    const ipA = "a".repeat(64);
    const ipB = "b".repeat(64);
    const subject = await ensureSubject(db);

    for (let index = 0; index < 3; index += 1) {
      const jobId = await createJob(db, subject, ipA);
      await cancelJob(db, subject, jobId);
    }
    expect(await dailyCount(db, ipA)).toBe(3);
    await expect(createJob(db, subject, ipA)).rejects.toThrow(/daily export limit reached/i);

    const otherJob = await createJob(db, subject, ipB);
    await cancelJob(db, subject, otherJob);
    expect(await dailyCount(db, ipB)).toBe(1);

    await db.query(
      "update public.daily_export_ip_usage set usage_date=usage_date-1 where ip_hash=$1",
      [ipA],
    );
    const nextDayJob = await createJob(db, subject, ipA);
    await cancelJob(db, subject, nextDayJob);
    expect(await dailyCount(db, ipA)).toBe(1);
  });

  it("atomically permits only one of two creates when the shared IP count is two", async () => {
    const ipHash = "c".repeat(64);
    const setupSubject = await ensureSubject(db);
    for (let index = 0; index < 2; index += 1) {
      const jobId = await createJob(db, setupSubject, ipHash);
      await cancelJob(db, setupSubject, jobId);
    }

    const subjects = await Promise.all([ensureSubject(db), ensureSubject(db)]);
    const results = await Promise.allSettled(
      subjects.map((subjectId) => createJob(db, subjectId, ipHash)),
    );

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(await dailyCount(db, ipHash)).toBe(3);
  });

  it("rolls back the daily increment when row reservation fails", async () => {
    const ipHash = "d".repeat(64);
    const subject = await ensureSubject(db);
    const firstJob = await createJob(db, subject, ipHash);
    await cancelJob(db, subject, firstJob);
    expect(await dailyCount(db, ipHash)).toBe(1);

    const usageId = randomUUID();
    await db.query("select * from public.reserve_export_rows($1,500,$2)", [subject, usageId]);
    await db.query("select public.settle_export_rows($1,500)", [usageId]);

    await expect(createJob(db, subject, ipHash)).rejects.toThrow(/insufficient export allowance/i);
    expect(await dailyCount(db, ipHash)).toBe(1);
  });

  it.each([
    { label: "Starter", plan: "starter", hash: "e".repeat(64), expiring: false, attempts: 10 },
    { label: "Advanced", plan: "scale", hash: "f".repeat(64), expiring: false, attempts: 4 },
    { label: "Legacy Pro", plan: "subscription", hash: "1".repeat(64), expiring: true, attempts: 4 },
    { label: "New Pro", plan: "pro_49", hash: "2".repeat(64), expiring: true, attempts: 4 },
    { label: "Scale", plan: "scale_pack", hash: "3".repeat(64), expiring: true, attempts: 4 },
  ])("does not apply the Free daily limit to $label", async ({ plan, hash, expiring, attempts }) => {
    const subject = await ensureSubject(db);
    await db.query(
      `insert into public.entitlement_grants
        (billing_subject_id,plan,rows_total,billing_period_start,billing_period_end)
       values ($1,$2,50000,$3,${expiring ? "now()+interval '1 year'" : "null"})`,
      [subject, plan, expiring ? new Date(Date.now() - 86_400_000).toISOString() : null],
    );

    for (let index = 0; index < attempts; index += 1) {
      const jobId = await createJob(db, subject, hash);
      await cancelJob(db, subject, jobId);
    }
    expect(await dailyCount(db, hash)).toBe(0);
  });

  it("lets an active paid user create when the same IP has exhausted its Free slots", async () => {
    const ipHash = "4".repeat(64);
    const subject = await ensureSubject(db);
    for (let index = 0; index < 3; index += 1) {
      const jobId = await createJob(db, subject, ipHash);
      await cancelJob(db, subject, jobId);
    }

    await db.query(
      "insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values($1,'starter',3000)",
      [subject],
    );
    const paidJob = await createJob(db, subject, ipHash);
    await cancelJob(db, subject, paidJob);

    expect(await dailyCount(db, ipHash)).toBe(3);
  });

  it.each([
    {
      label: "expired",
      start: new Date(Date.now() - 60 * 86_400_000).toISOString(),
      end: new Date(Date.now() - 86_400_000).toISOString(),
      hash: "5".repeat(64),
    },
    {
      label: "future",
      start: new Date(Date.now() + 86_400_000).toISOString(),
      end: new Date(Date.now() + 31 * 86_400_000).toISOString(),
      hash: "6".repeat(64),
    },
  ])("treats a $label paid grant as Free", async ({ start, end, hash }) => {
    const subject = await ensureSubject(db);
    await db.query(
      `insert into public.entitlement_grants
        (billing_subject_id,plan,rows_total,billing_period_start,billing_period_end)
       values ($1,'subscription',8000,$2,$3)`,
      [subject, start, end],
    );

    for (let index = 0; index < 3; index += 1) {
      const jobId = await createJob(db, subject, hash);
      await cancelJob(db, subject, jobId);
    }
    await expect(createJob(db, subject, hash)).rejects.toThrow(/daily export limit reached/i);
    expect(await dailyCount(db, hash)).toBe(3);
  });

  it("bypasses the Free limit for a permanent support paid grant", async () => {
    const ipHash = "7".repeat(64);
    const subject = await ensureSubject(db);
    await db.query(
      `insert into public.entitlement_grants
        (billing_subject_id,plan,rows_total,provider,provider_grant_key)
       values ($1,'starter',3000,'support',$2)`,
      [subject, `support:${randomUUID()}:3000`],
    );

    for (let index = 0; index < 4; index += 1) {
      const jobId = await createJob(db, subject, ipHash);
      await cancelJob(db, subject, jobId);
    }
    expect(await dailyCount(db, ipHash)).toBe(0);
  });

  it("restores the Free limit as soon as the last paid entitlement expires", async () => {
    const ipHash = "8".repeat(64);
    const subject = await ensureSubject(db);
    const grant = await db.query<{ id: string }>(
      `insert into public.entitlement_grants
        (billing_subject_id,plan,rows_total,billing_period_start,billing_period_end)
       values ($1,'pro_49',25000,now()-interval '1 day',now()+interval '1 day')
       returning id`,
      [subject],
    );

    for (let index = 0; index < 4; index += 1) {
      const jobId = await createJob(db, subject, ipHash);
      await cancelJob(db, subject, jobId);
    }
    expect(await dailyCount(db, ipHash)).toBe(0);

    await db.query(
      "update public.entitlement_grants set billing_period_end=now()-interval '1 second' where id=$1",
      [grant.rows[0].id],
    );
    for (let index = 0; index < 3; index += 1) {
      const jobId = await createJob(db, subject, ipHash);
      await cancelJob(db, subject, jobId);
    }
    await expect(createJob(db, subject, ipHash)).rejects.toThrow(/daily export limit reached/i);
    expect(await dailyCount(db, ipHash)).toBe(3);
  });

  it("still rejects an active paid customer whose entire row allowance is exhausted", async () => {
    const ipHash = "9".repeat(64);
    const subject = await ensureSubject(db);
    await db.query(
      "insert into public.entitlement_grants(billing_subject_id,plan,rows_total) values($1,'starter',3000)",
      [subject],
    );
    const usageId = randomUUID();
    await db.query("select * from public.reserve_export_rows($1,3500,$2)", [subject, usageId]);
    await db.query("select public.settle_export_rows($1,3500)", [usageId]);

    await expect(createJob(db, subject, ipHash)).rejects.toThrow(/insufficient export allowance/i);
    expect(await dailyCount(db, ipHash)).toBe(0);
  });

  it("requires a valid hash before the RPC for every request", async () => {
    const freeSubject = await ensureSubject(db);
    await expect(db.query(
      "select public.create_export_job($1,$2,$3,$4,$5,$6,$7,$8)",
      [freeSubject, randomUUID(), randomUUID(), "example.user", 1, 200, null, 3600],
    )).rejects.toThrow(/invalid export IP hash/i);
  });

  it("stores only the HMAC hash and never a raw IP or user identifier", async () => {
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema='public' and table_name='daily_export_ip_usage'
       order by ordinal_position`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual([
      "ip_hash", "usage_date", "export_count", "created_at", "updated_at",
    ]);
    const values = await db.query<{ ip_hash: string }>(
      "select ip_hash from public.daily_export_ip_usage",
    );
    expect(values.rows.every((row) => /^[0-9a-f]{64}$/.test(row.ip_hash))).toBe(true);
  });
});
