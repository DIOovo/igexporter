import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

type Claim = { id: string; lease_token: string; subject_id: string; snapshot_id: string | null };

async function scalar<T>(db: PGlite, sql: string, args: unknown[] = []) {
  return (await db.query<{ value: T }>(sql, args)).rows[0].value;
}

async function completeSnapshot(db: PGlite, owner: string, account: string) {
  const id = randomUUID();
  const lease = randomUUID();
  const { target_id } = await scalar<{ target_id: string }>(db,
    "select public.start_tracking_snapshot($1,$2,$3,$3,null,null,1,10000,200) value", [owner, id, account]);
  await db.query("select public.claim_unfollower_snapshot_batch($1,$2)", [id, lease]);
  await db.query("select public.append_tracking_snapshot_page($1,$2,1,null,null,false,50,5,$3::jsonb)",
    [id, lease, JSON.stringify([{ instagram_user_id: "member", username: "member" }])]);
  await db.query("select public.finalize_tracking_snapshot($1,'complete','complete')", [id]);
  return { id, targetId: target_id };
}

it("reuses the Tracking authorization, leases one due run, persists its snapshot, and stops revoked opt-ins", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const files = (await readdir(new URL("../supabase/migrations", import.meta.url)))
      .filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }

    const owner = randomUUID();
    const other = randomUUID();
    const enroll = (subjectId: string, snapshotId: string) =>
      scalar<string>(db, "select public.enable_weekly_tracking_check($1,$2) value", [subjectId, snapshotId]);
    for (const subject of [owner, other]) {
      const customer = randomUUID();
      await db.query("select public.ensure_billing_subject($1)", [subject]);
      await db.query("insert into public.billing_customers (id, canonical_subject_id, email_identity_hmac) values ($1,$2,$3)",
        [customer, subject, subject.replaceAll("-", "").repeat(2)]);
      if (subject === other) {
        await db.query("insert into public.weekly_tracking_recipients values ($1,$2)", [customer, randomUUID()]);
      }
      await db.query("select public.grant_tracking_entitlement($1,'tracking_pro','active',5000,'monthly','support',$2,null,null,null)",
        [subject, `support:${subject}`]);
    }

    const first = await completeSnapshot(db, owner, "first");
    const second = await completeSnapshot(db, owner, "second");
    expect(await enroll(owner, first.id)).toBe("verification_required");
    expect(await enroll(other, first.id)).toBe("baseline_required");
    await db.query("insert into public.weekly_tracking_recipients select id, $2 from public.billing_customers where canonical_subject_id=$1",
      [owner, randomUUID()]);
    expect(await enroll(owner, first.id)).toBe("enabled");
    expect(await enroll(owner, first.id)).toBe("enabled");
    expect(await enroll(owner, second.id)).toBe("already_enabled");

    await db.exec("set role anon");
    await expect(db.query("select public.claim_weekly_tracking_check()")).rejects.toThrow(/permission denied/);
    await expect(db.query("select * from public.weekly_tracking_recipients")).rejects.toThrow(/permission denied/);
    await db.exec("reset role");
    expect(await scalar<Claim | null>(db, "select public.claim_weekly_tracking_check() value")).toBeNull();
    await db.exec("update public.weekly_tracking_checks set next_run_at=now();");
    await db.query("update public.unfollower_snapshots set completed_at=now()-interval '7 days' where id=$1", [first.id]);

    await db.exec("set role service_role");
    const claim = await scalar<Claim>(db, "select public.claim_weekly_tracking_check() value");
    expect(claim.subject_id).toBe(owner);
    expect(await scalar<Claim | null>(db, "select public.claim_weekly_tracking_check() value")).toBeNull();
    const canRun = () => scalar<boolean>(db, "select public.weekly_tracking_check_can_run($1,$2) value",
      [claim.id, claim.lease_token]);
    expect(await canRun()).toBe(true);

    const start = (account: string, count: number) => scalar<string | null>(db,
      "select public.start_weekly_tracking_snapshot($1,$2,$3,$4,$4,null,null,$5,10000,200) value",
      [claim.id, claim.lease_token, randomUUID(), account, count]);
    expect(await start("second", 1)).toBeNull();
    expect(await start("first", 5000)).toBeNull();
    const snapshotId = await start("first", 1);
    expect(snapshotId).toBeTruthy();
    expect(await start("first", 1)).toBe(snapshotId);
    await db.exec("reset role");

    await db.query("update public.tracking_entitlements set status='expired' where billing_subject_id=$1", [owner]);
    expect(await canRun()).toBe(false);
    await db.query("update public.tracking_entitlements set status='active' where billing_subject_id=$1", [owner]);
    expect(await scalar<boolean>(db, "select public.stop_tracking_target($1,$2) value", [owner, first.targetId])).toBe(true);
    expect(await canRun()).toBe(false);
    expect(await scalar<number>(db, "select count(*)::int value from public.weekly_tracking_checks")).toBe(0);
    expect(await scalar<number>(db, "select count(*)::int value from public.entitlement_usage")).toBe(0);
  } finally {
    await db.close();
  }
}, 60_000);
