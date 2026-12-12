import "server-only";

import { createEmailIdentityHmac } from "@/lib/billing/customer-identity";
import { EXPORT_JOB_MAX_TOTAL_PAGES, getServerConfig, UNFOLLOWER_SNAPSHOT_MAX_ROWS } from "@/lib/config";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { siteUrl } from "@/lib/site";
import { AppError } from "@/lib/socialcrawl/errors";
import { createUnfollowerTrackerService } from "@/lib/unfollower-tracker/service";
import { createWeeklyTrackingStore, type WeeklyTrackingStore } from "@/lib/unfollower-tracker/weekly-store";

const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * MINUTE;
const EMAIL_RETRY_WINDOW = 23 * 60 * MINUTE;
const MAX_FAILURES = 3;

async function loadProfile(handle: string) {
  const config = getServerConfig();
  return (await fetchInstagramProfile(handle, config.apiKey, config.maxPages)).profile;
}

async function sendNotice(email: string, count: number, snapshotId: string, idempotencyKey: string) {
  const url = new URL("/unfollower-tracker", siteUrl);
  url.searchParams.set("snapshot", snapshotId);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      from: process.env.WEEKLY_TRACKING_FROM_EMAIL?.trim(),
      to: [email],
      subject: "Your weekly Unfollower Tracker update",
      text: `${count} ${count === 1 ? "account no longer follows" : "accounts no longer follow"} the profile you monitor, based on two complete follower snapshots.\n\nView your result: ${url.href}\n\nYou can turn off weekly checks from Unfollower Tracker.`,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Weekly Tracking email delivery failed.");
}

interface Dependencies {
  store: WeeklyTrackingStore;
  snapshots: Pick<ReturnType<typeof createUnfollowerTrackerService>, "getSnapshot" | "continueSnapshot" | "countUnfollowers">;
  profile: typeof loadProfile;
  send: typeof sendNotice;
  emailIdentityHmac: typeof createEmailIdentityHmac;
  now: () => number;
}

export async function runWeeklyTrackingCheck(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = {
    store: overrides.store ?? createWeeklyTrackingStore(),
    snapshots: overrides.snapshots ?? createUnfollowerTrackerService({ pagesPerBatch: 10, batchTimeBudgetMs: 25_000 }),
    profile: overrides.profile ?? loadProfile,
    send: overrides.send ?? sendNotice,
    emailIdentityHmac: overrides.emailIdentityHmac ?? createEmailIdentityHmac,
    now: overrides.now ?? Date.now,
  };
  const check = await deps.store.claim();
  if (!check) return "idle";

  const release = (delay: number, progress: Parameters<WeeklyTrackingStore["update"]>[1] = {}) =>
    deps.store.update(check, {
      next_run_at: new Date(deps.now() + delay).toISOString(),
      lease_token: null,
      lease_expires_at: null,
      ...progress,
    });
  const finish = () => release(WEEK, { snapshot_id: null, email_attempted_at: null, failures: 0 });

  try {
    if (!await deps.store.allowed(check)) {
      await finish();
      return "skipped";
    }

    if (!check.snapshot_id) {
      const profile = await deps.profile(check.username);
      if (profile.isPrivate || profile.instagramUserId !== check.instagram_user_id
          || profile.followersCount > UNFOLLOWER_SNAPSHOT_MAX_ROWS) {
        await finish();
        return "unavailable";
      }
      const snapshotId = await deps.store.start(check, {
        ...profile, instagramUserId: check.instagram_user_id,
      }, UNFOLLOWER_SNAPSHOT_MAX_ROWS, EXPORT_JOB_MAX_TOTAL_PAGES);
      if (!snapshotId) {
        await finish();
        return "skipped";
      }
      await release(MINUTE, { failures: 0 });
      return "pending";
    }

    let snapshot = await deps.snapshots.getSnapshot(check.snapshot_id);
    if (snapshot.status === "ready" || snapshot.status === "running") {
      snapshot = await deps.snapshots.continueSnapshot(snapshot.id, check.subject_id);
    }
    if (snapshot.status === "ready" || snapshot.status === "running") {
      await release(MINUTE, { failures: 0 });
      return "pending";
    }
    if (snapshot.status !== "complete") {
      await finish();
      return "unavailable";
    }

    const count = await deps.snapshots.countUnfollowers(snapshot, check.subject_id);
    if (count <= 0) {
      await finish();
      return "no_change";
    }
    if (check.email_attempted_at && deps.now() - Date.parse(check.email_attempted_at) >= EMAIL_RETRY_WINDOW) {
      await finish();
      return "delivery_abandoned";
    }

    const recipient = await deps.store.recipient(check.customer_id);
    if (!recipient || deps.emailIdentityHmac(recipient.email) !== recipient.emailIdentityHmac
        || !await deps.store.allowed(check)) {
      await finish();
      return "skipped";
    }
    if (!check.email_attempted_at && !await deps.store.update(check, {
      email_attempted_at: new Date(deps.now()).toISOString(),
    })) return "skipped";

    await deps.send(recipient.email.toLowerCase(), count, snapshot.id, `weekly-tracking/${check.id}/${snapshot.id}`);
    await finish();
    return "sent";
  } catch (error) {
    if (error instanceof AppError && error.code === "EXPORT_JOB_BUSY") {
      await release(MINUTE);
      return "pending";
    }
    if (check.failures + 1 >= MAX_FAILURES) {
      await finish();
      return "retry_exhausted";
    }
    await release((check.failures + 1) * MINUTE, { failures: check.failures + 1 });
    return "retry";
  }
}
