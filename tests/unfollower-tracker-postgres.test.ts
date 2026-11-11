import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

async function database() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  const files = (await readdir(new URL("../supabase/migrations", import.meta.url)))
    .filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  }
  return db;
}

async function start(db: PGlite, subjectId: string, snapshotId: string, usageId: string) {
  return db.query<{ result: Record<string, unknown> }>(`
    select public.start_unfollower_snapshot(
      $1,$2,$3,'target-instagram-id','demo',null,null,2,2,10000,200,3600,24
    ) as result
  `, [subjectId, snapshotId, usageId]);
}

async function startWith(db: PGlite, input: {
  subjectId: string;
  snapshotId: string;
  usageId: string;
  targetId?: string;
  profileFollowers: number;
  requestedRows: number;
  supportedRows?: number;
}) {
  return db.query<{ result: Record<string, unknown> }>(`
    select public.start_unfollower_snapshot(
      $1,$2,$3,$4,'demo',null,null,$5,$6,$7,200,3600,24
    ) as result
  `, [input.subjectId, input.snapshotId, input.usageId, input.targetId ?? "target-instagram-id", input.profileFollowers, input.requestedRows, input.supportedRows ?? 10_000]);
}

async function createExportJob(db: PGlite, subjectId: string, ipHash: string) {
  const jobId = randomUUID();
  await db.query(
    "select public.create_export_job($1,$2,$3,'demo',1,200,$4,3600)",
    [subjectId, jobId, randomUUID(), ipHash],
  );
  return jobId;
}

async function cancelExportJob(db: PGlite, subjectId: string, jobId: string) {
  await db.query("select public.cancel_export_job($1,$2,86400)", [jobId, subjectId]);
}

async function dailyExportCount(db: PGlite, ipHash: string) {
  const result = await db.query<{ export_count: number }>(`
    select export_count from public.daily_export_ip_usage
    where ip_hash=$1 and usage_date=(timezone('UTC',now()))::date
  `, [ipHash]);
  return result.rows[0]?.export_count ?? 0;
}

describe("015 Unfollower Tracker migration", () => {
  it("applies after 001-014, shares one active target job, checkpoints idempotently and reuses 24h", async () => {
    const db = await database();
    try {
      const subjectA = randomUUID();
      const subjectB = randomUUID();
      const snapshotId = randomUUID();
      const usageId = randomUUID();
      const created = await start(db, subjectA, snapshotId, usageId);
      expect(created.rows[0].result.start_kind).toBe("created");

      const shared = await start(db, subjectB, randomUUID(), randomUUID());
      expect(shared.rows[0].result.start_kind).toBe("shared_active");
      expect(shared.rows[0].result.snapshot_id).toBe(snapshotId);
      const usages = await db.query<{ count: number }>("select count(*)::int as count from public.entitlement_usage");
      expect(usages.rows[0].count).toBe(1);

      const lease = randomUUID();
      await db.query("select public.claim_unfollower_snapshot_batch($1,$2,75)", [snapshotId, lease]);
      const rows = [
        { instagram_user_id: "1", username: "old_name" },
        { instagram_user_id: "1", username: "renamed" },
        { instagram_user_id: "2", username: "second" },
      ];
      await db.query(
        "select public.append_unfollower_snapshot_page($1,$2,1,null,null,false,50,5,$3::jsonb,3600)",
        [snapshotId, lease, JSON.stringify(rows)],
      );
      const replay = await db.query<{ result: Record<string, unknown> }>(
        "select public.append_unfollower_snapshot_page($1,$2,1,null,null,false,50,5,$3::jsonb,3600) as result",
        [snapshotId, lease, JSON.stringify(rows)],
      );
      expect(replay.rows[0].result.checkpoint_applied).toBe(false);
      const checkpoint = await db.query<{ unique_rows: number; pages_fetched: number; credits_used: number; duplicate_rows_dropped: number }>(
        "select unique_rows,pages_fetched,credits_used,duplicate_rows_dropped from public.unfollower_snapshots where id=$1",
        [snapshotId],
      );
      expect(checkpoint.rows[0]).toEqual({ unique_rows: 2, pages_fetched: 1, credits_used: 5, duplicate_rows_dropped: 1 });

      await db.query("select public.finalize_unfollower_snapshot($1,'complete','complete',null)", [snapshotId]);
      const usage = await db.query<{ status: string; rows_consumed: number }>("select status,rows_consumed from public.entitlement_usage where id=$1", [usageId]);
      expect(usage.rows[0]).toEqual({ status: "committed", rows_consumed: 2 });

      const reused = await start(db, subjectB, randomUUID(), randomUUID());
      expect(reused.rows[0].result.start_kind).toBe("reused");
      expect(reused.rows[0].result.snapshot_id).toBe(snapshotId);
      const usageAfterReuse = await db.query<{ count: number }>("select count(*)::int as count from public.entitlement_usage");
      expect(usageAfterReuse.rows[0].count).toBe(2);
    } finally {
      await db.close();
    }
  });

  it("keeps all tables service-role-only and records stable ids, completeness and lease state", async () => {
    const sql = await readFile(new URL("../supabase/migrations/015_unfollower_tracker.sql", import.meta.url), "utf8");
    expect(sql).toContain("instagram_user_id text not null");
    expect(sql).toContain("unfollower_snapshots_one_active_target_idx");
    expect(sql).toContain("where status in ('ready', 'running')");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on table public.unfollower_snapshot_members from public, anon, authenticated");
    expect(sql).toContain("p_refresh_hours integer default 24");
    expect(sql).toContain("create table public.unfollower_snapshot_access");
    expect(sql).toContain("revoke all on table public.unfollower_snapshot_access from public, anon, authenticated");
  });

  it("rejects insufficient allowance and oversized profiles before creating a runnable snapshot", async () => {
    const db = await database();
    try {
      const subject = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subject]);
      await db.query("update public.entitlement_grants set rows_total=500 where billing_subject_id=$1 and plan='free'", [subject]);
      await expect(startWith(db, {
        subjectId: subject,
        snapshotId: randomUUID(),
        usageId: randomUUID(),
        profileFollowers: 2_000,
        requestedRows: 2_000,
      })).rejects.toThrow(/insufficient snapshot allowance/);
      await expect(startWith(db, {
        subjectId: subject,
        snapshotId: randomUUID(),
        usageId: randomUUID(),
        targetId: "too-large",
        profileFollowers: 10_001,
        requestedRows: 10_001,
      })).rejects.toThrow(/exceeds supported capacity/);
      const counts = await db.query<{ snapshots: number; usages: number }>(`
        select
          (select count(*)::int from public.unfollower_snapshots) snapshots,
          (select count(*)::int from public.entitlement_usage) usages
      `);
      expect(counts.rows[0]).toEqual({ snapshots: 0, usages: 0 });
    } finally {
      await db.close();
    }
  });

  it("releases incomplete work, deletes members, retains diagnostics, and reuses it as a 24h cooldown", async () => {
    const db = await database();
    try {
      const subjectA = randomUUID();
      const subjectB = randomUUID();
      const snapshotId = randomUUID();
      const usageId = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subjectA]);
      await db.query("update public.entitlement_grants set rows_total=3000 where billing_subject_id=$1 and plan='free'", [subjectA]);
      await startWith(db, { subjectId: subjectA, snapshotId, usageId, profileFollowers: 2_000, requestedRows: 2_000 });
      const lease = randomUUID();
      await db.query("select public.claim_unfollower_snapshot_batch($1,$2,75)", [snapshotId, lease]);
      const providerRows = Array.from({ length: 50 }, (_, index) => ({
        instagram_user_id: `provider-${index}`,
        username: `user_${index}`,
      }));
      await db.query(
        "select public.append_unfollower_snapshot_page($1,$2,1,null,null,false,50,5,$3::jsonb,3600)",
        [snapshotId, lease, JSON.stringify(providerRows)],
      );
      await db.query("select public.finalize_unfollower_snapshot($1,'incomplete','coverage_shortfall',null)", [snapshotId]);
      const settled = await db.query<{
        status: string; rows_consumed: number; unique_rows: number; provider_rows_received: number; members: number; access_rows: number;
      }>(`
        select u.status,u.rows_consumed,s.unique_rows,s.provider_rows_received,
          (select count(*)::int from public.unfollower_snapshot_members where snapshot_id=s.id) members,
          (select count(*)::int from public.unfollower_snapshot_access where snapshot_id=s.id) access_rows
        from public.unfollower_snapshots s join public.entitlement_usage u on u.id=s.usage_id where s.id=$1
      `, [snapshotId]);
      expect(settled.rows[0]).toEqual({ status: "released", rows_consumed: 0, unique_rows: 50, provider_rows_received: 50, members: 0, access_rows: 0 });
      const cooldown = await startWith(db, { subjectId: subjectB, snapshotId: randomUUID(), usageId: randomUUID(), profileFollowers: 2_000, requestedRows: 2_000 });
      expect(cooldown.rows[0].result).toMatchObject({ snapshot_id: snapshotId, start_kind: "unavailable" });
      const usages = await db.query<{ count: number }>("select count(*)::int count from public.entitlement_usage");
      expect(usages.rows[0].count).toBe(1);
    } finally {
      await db.close();
    }
  });

  it("expires stale running work without charging and cleanup is idempotent", async () => {
    const db = await database();
    try {
      const snapshotId = randomUUID();
      const usageId = randomUUID();
      await startWith(db, { subjectId: randomUUID(), snapshotId, usageId, profileFollowers: 2, requestedRows: 2 });
      const lease = randomUUID();
      await db.query("select public.claim_unfollower_snapshot_batch($1,$2,75)", [snapshotId, lease]);
      await db.query(
        "select public.append_unfollower_snapshot_page($1,$2,1,null,'cursor-2',true,50,5,$3::jsonb,3600)",
        [snapshotId, lease, JSON.stringify([{ instagram_user_id: "1", username: "one" }])],
      );
      await db.query("update public.unfollower_snapshots set active_expires_at=now()-interval '1 second' where id=$1", [snapshotId]);
      expect((await db.query<{ count: number }>("select public.expire_unfollower_snapshots(null,10)::int count")).rows[0].count).toBe(1);
      expect((await db.query<{ count: number }>("select public.expire_unfollower_snapshots(null,10)::int count")).rows[0].count).toBe(0);
      const state = await db.query<{ snapshot_status: string; usage_status: string; rows_consumed: number; members: number }>(`
        select s.status snapshot_status,u.status usage_status,u.rows_consumed,
          (select count(*)::int from public.unfollower_snapshot_members where snapshot_id=s.id) members
        from public.unfollower_snapshots s join public.entitlement_usage u on u.id=s.usage_id where s.id=$1
      `, [snapshotId]);
      expect(state.rows[0]).toEqual({ snapshot_status: "incomplete", usage_status: "released", rows_consumed: 0, members: 0 });
    } finally {
      await db.close();
    }
  });

  it("reuses complete provider data but requires each subject to fund result access", async () => {
    const db = await database();
    try {
      const subjectA = randomUUID();
      const subjectB = randomUUID();
      const snapshotId = randomUUID();
      const usageId = randomUUID();
      await startWith(db, { subjectId: subjectA, snapshotId, usageId, profileFollowers: 2, requestedRows: 2 });
      const lease = randomUUID();
      await db.query("select public.claim_unfollower_snapshot_batch($1,$2,75)", [snapshotId, lease]);
      await db.query(
        "select public.append_unfollower_snapshot_page($1,$2,1,null,null,false,50,5,$3::jsonb,3600)",
        [snapshotId, lease, JSON.stringify([{ instagram_user_id: "1", username: "one" }, { instagram_user_id: "2", username: "two" }])],
      );
      await db.query("select public.finalize_unfollower_snapshot($1,'complete','complete',null)", [snapshotId]);
      await db.query("select public.ensure_billing_subject($1)", [subjectB]);
      const drainUsageId = randomUUID();
      await db.query("select public.reserve_export_rows($1,199,$2)", [subjectB, drainUsageId]);
      await db.query("select public.settle_export_rows($1,199)", [drainUsageId]);
      const beforeAccess = await db.query<{ status: string | null }>(
        "select public.unfollower_snapshot_access_status($1,$2) status",
        [snapshotId, subjectB],
      );
      expect(beforeAccess.rows[0].status).toBeNull();
      const beforeBalance = await db.query<{ remaining_rows: number }>(
        "select remaining_rows from public.billing_row_balance($1)",
        [subjectB],
      );
      expect(beforeBalance.rows[0].remaining_rows).toBe(1);
      await expect(startWith(db, {
        subjectId: subjectB,
        snapshotId: randomUUID(),
        usageId: randomUUID(),
        profileFollowers: 2,
        requestedRows: 2,
      })).rejects.toThrow(/insufficient snapshot allowance/);
      const snapshots = await db.query<{ count: number }>("select count(*)::int count from public.unfollower_snapshots");
      const access = await db.query<{ count: number }>(`
        select count(*)::int count from public.unfollower_snapshot_access a
        join public.entitlement_usage u on u.id=a.usage_id
        where a.snapshot_id=$1 and u.billing_subject_id=$2
      `, [snapshotId, subjectB]);
      expect(snapshots.rows[0].count).toBe(1);
      expect(access.rows[0].count).toBe(0);
    } finally {
      await db.close();
    }
  });

  it("never completes a real reserved snapshot when provider identities overflow into quota skips", async () => {
    const db = await database();
    try {
      async function runScenario(targetId: string, providerRows: number) {
        const subjectId = randomUUID();
        const snapshotId = randomUUID();
        const usageId = randomUUID();
        await db.query("select public.ensure_billing_subject($1)", [subjectId]);
        await db.query("update public.entitlement_grants set rows_total=4853 where billing_subject_id=$1 and plan='free'", [subjectId]);
        await startWith(db, {
          subjectId,
          snapshotId,
          usageId,
          targetId,
          profileFollowers: 4_853,
          requestedRows: 4_853,
        });
        const lease = randomUUID();
        await db.query("select public.claim_unfollower_snapshot_batch($1,$2,75)", [snapshotId, lease]);
        const rows = Array.from({ length: providerRows }, (_, index) => ({
          instagram_user_id: `${targetId}-${index}`,
          username: `user_${index}`,
        }));
        await db.query(
          "select public.append_unfollower_snapshot_page($1,$2,1,null,null,false,5000,5,$3::jsonb,3600)",
          [snapshotId, lease, JSON.stringify(rows)],
        );
        await db.query("select public.finalize_unfollower_snapshot($1,'complete','complete',null)", [snapshotId]);
        return db.query<{
          status: string;
          stop_reason: string;
          unique_rows: number;
          quota_rows_skipped: number;
          usage_status: string;
          rows_consumed: number;
          members: number;
        }>(`
          select s.status,s.stop_reason,s.unique_rows,s.quota_rows_skipped,
            u.status usage_status,u.rows_consumed,
            (select count(*)::int from public.unfollower_snapshot_members m where m.snapshot_id=s.id) members
          from public.unfollower_snapshots s
          join public.entitlement_usage u on u.id=s.usage_id
          where s.id=$1
        `, [snapshotId]);
      }

      const overflow = await runScenario("overflow-target", 4_854);
      expect(overflow.rows[0]).toEqual({
        status: "incomplete",
        stop_reason: "quota_rows_skipped",
        unique_rows: 4_853,
        quota_rows_skipped: 1,
        usage_status: "released",
        rows_consumed: 0,
        members: 0,
      });

      const exact = await runScenario("exact-target", 4_853);
      expect(exact.rows[0]).toMatchObject({
        status: "complete",
        stop_reason: "complete",
        unique_rows: 4_853,
        quota_rows_skipped: 0,
        usage_status: "committed",
        rows_consumed: 4_853,
        members: 4_853,
      });

      const short = await runScenario("short-target", 4_852);
      expect(short.rows[0]).toMatchObject({
        status: "incomplete",
        stop_reason: "coverage_shortfall",
        unique_rows: 4_852,
        quota_rows_skipped: 0,
        usage_status: "released",
        rows_consumed: 0,
        members: 0,
      });

      const overflowBaseline = await db.query<{ count: number }>(`
        select count(*)::int count from public.unfollower_snapshots
        where target_id=(select id from public.unfollower_targets where instagram_user_id='overflow-target')
          and status='complete'
      `);
      expect(overflowBaseline.rows[0].count).toBe(0);
    } finally {
      await db.close();
    }
  }, 60_000);

  it("keeps Unfollower Tracker completely separate from the ordinary Export daily IP counter", async () => {
    const db = await database();
    try {
      const ipA = "c".repeat(64);
      const subjectA = randomUUID();
      await startWith(db, {
        subjectId: subjectA,
        snapshotId: randomUUID(),
        usageId: randomUUID(),
        targetId: "counter-target-a",
        profileFollowers: 2,
        requestedRows: 2,
      });
      expect(await dailyExportCount(db, ipA)).toBe(0);

      for (let index = 0; index < 3; index += 1) {
        const jobId = await createExportJob(db, subjectA, ipA);
        await cancelExportJob(db, subjectA, jobId);
      }
      expect(await dailyExportCount(db, ipA)).toBe(3);
      await expect(createExportJob(db, subjectA, ipA)).rejects.toThrow(/daily export limit reached/i);

      const ipB = "d".repeat(64);
      const subjectB = randomUUID();
      const ordinaryJob = await createExportJob(db, subjectB, ipB);
      await cancelExportJob(db, subjectB, ordinaryJob);
      expect(await dailyExportCount(db, ipB)).toBe(1);

      const snapshotId = randomUUID();
      await startWith(db, {
        subjectId: subjectB,
        snapshotId,
        usageId: randomUUID(),
        targetId: "counter-target-b",
        profileFollowers: 2,
        requestedRows: 2,
      });
      expect(await dailyExportCount(db, ipB)).toBe(1);

      const lease = randomUUID();
      await db.query("select public.claim_unfollower_snapshot_batch($1,$2,75)", [snapshotId, lease]);
      await db.query(
        "select public.append_unfollower_snapshot_page($1,$2,1,null,null,false,50,5,$3::jsonb,3600)",
        [snapshotId, lease, JSON.stringify([
          { instagram_user_id: "one", username: "one" },
          { instagram_user_id: "two", username: "two" },
        ])],
      );
      await db.query("select public.finalize_unfollower_snapshot($1,'complete','complete',null)", [snapshotId]);
      await startWith(db, {
        subjectId: randomUUID(),
        snapshotId: randomUUID(),
        usageId: randomUUID(),
        targetId: "counter-target-b",
        profileFollowers: 2,
        requestedRows: 2,
      });
      expect(await dailyExportCount(db, ipB)).toBe(1);
    } finally {
      await db.close();
    }
  }, 30_000);
});
