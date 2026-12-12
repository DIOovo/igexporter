import { describe, expect, it, vi } from "vitest";

import { AppError } from "@/lib/socialcrawl/errors";
import type { InternalUnfollowerSnapshot } from "@/lib/unfollower-tracker/types";
import { runWeeklyTrackingCheck } from "@/lib/unfollower-tracker/weekly";
import type { WeeklyCheck, WeeklyTrackingStore } from "@/lib/unfollower-tracker/weekly-store";

const NOW = Date.parse("2026-12-12T08:00:00Z");
const SNAPSHOT = "22222222-2222-4222-8222-222222222222";

function scenario(overrides: Partial<WeeklyCheck> = {}) {
  const check: WeeklyCheck = {
    id: "check", customer_id: "customer", subject_id: "subject", username: "public",
    instagram_user_id: "profile-id", snapshot_id: SNAPSHOT, email_attempted_at: null,
    lease_token: "lease", failures: 0, ...overrides,
  };
  const store = {
    rememberVerifiedRecipient: vi.fn<WeeklyTrackingStore["rememberVerifiedRecipient"]>(),
    settings: vi.fn<WeeklyTrackingStore["settings"]>(),
    enable: vi.fn<WeeklyTrackingStore["enable"]>(),
    disable: vi.fn<WeeklyTrackingStore["disable"]>(),
    claim: vi.fn(async () => check as WeeklyCheck | null),
    allowed: vi.fn(async () => true),
    start: vi.fn(async () => SNAPSHOT),
    recipient: vi.fn(async () => ({ email: "verified@example.test", emailIdentityHmac: "verified-hmac" })),
    update: vi.fn<WeeklyTrackingStore["update"]>().mockResolvedValue(true),
  };
  const initial = { id: SNAPSHOT, status: "complete" } as InternalUnfollowerSnapshot;
  const snapshots = {
    getSnapshot: vi.fn(async () => initial),
    continueSnapshot: vi.fn(async () => initial),
    countUnfollowers: vi.fn(async () => 3),
  };
  const profile = vi.fn(async () => ({
    handle: "public", username: "public", instagramUserId: "profile-id",
    isPrivate: false, followersCount: 19, profileUrl: "https://www.instagram.com/public/",
  }));
  const send = vi.fn(async () => undefined);
  return {
    check, store, snapshots, profile, send,
    run: () => runWeeklyTrackingCheck({ store, snapshots, profile, send, emailIdentityHmac: () => "verified-hmac", now: () => NOW }),
  };
}

describe("weekly Tracking runner", () => {
  it("starts an eligible public profile and resumes the same persisted snapshot on later ticks", async () => {
    const run = scenario({ snapshot_id: null });
    expect(await run.run()).toBe("pending");
    expect(run.profile).toHaveBeenCalledOnce();
    expect(run.store.start).toHaveBeenCalledOnce();
    expect(run.snapshots.continueSnapshot).not.toHaveBeenCalled();
    run.check.snapshot_id = SNAPSHOT;
    run.snapshots.getSnapshot.mockResolvedValueOnce({ id: SNAPSHOT, status: "ready" } as InternalUnfollowerSnapshot);
    expect(await run.run()).toBe("sent");
    expect(run.snapshots.continueSnapshot).toHaveBeenCalledWith(SNAPSHOT, "subject");
    expect(run.profile).toHaveBeenCalledOnce();
    expect(run.send).toHaveBeenCalledExactlyOnceWith(
      "verified@example.test", 3, SNAPSHOT, `weekly-tracking/check/${SNAPSHOT}`,
    );
  });

  it.each(["incomplete", "failed"] as const)("skips a %s snapshot without comparing or notifying", async (status) => {
    const run = scenario();
    run.snapshots.getSnapshot.mockResolvedValueOnce({ id: SNAPSHOT, status } as InternalUnfollowerSnapshot);
    expect(await run.run()).toBe("unavailable");
    expect(run.snapshots.countUnfollowers).not.toHaveBeenCalled();
    expect(run.send).not.toHaveBeenCalled();
  });

  it("does not notify for an unchanged complete snapshot", async () => {
    const run = scenario();
    run.snapshots.countUnfollowers.mockResolvedValue(0);
    expect(await run.run()).toBe("no_change");
    expect(run.send).not.toHaveBeenCalled();
  });

  it("does not fetch a profile when paid access has expired or opt-in was revoked", async () => {
    const run = scenario({ snapshot_id: null });
    run.store.allowed.mockResolvedValue(false);
    expect(await run.run()).toBe("skipped");
    expect(run.profile).not.toHaveBeenCalled();
    expect(run.send).not.toHaveBeenCalled();
  });

  it("does not start a recurring fetch when a renamed profile's handle now belongs to another identity", async () => {
    const run = scenario({ snapshot_id: null });
    run.profile.mockResolvedValue({ ...await run.profile(), instagramUserId: "different-profile" });
    expect(await run.run()).toBe("unavailable");
    expect(run.store.start).not.toHaveBeenCalled();
  });

  it("reschedules a busy snapshot without spending a retry", async () => {
    const run = scenario();
    run.snapshots.getSnapshot.mockResolvedValueOnce({ id: SNAPSHOT, status: "running" } as InternalUnfollowerSnapshot);
    run.snapshots.continueSnapshot.mockRejectedValueOnce(new AppError("EXPORT_JOB_BUSY", 409));
    expect(await run.run()).toBe("pending");
    expect(run.store.update).toHaveBeenCalledWith(run.check, {
      next_run_at: new Date(NOW + 60_000).toISOString(), lease_token: null, lease_expires_at: null,
    });
  });

  it("retries ambiguous delivery with the same idempotency key and bounds the retry window", async () => {
    const run = scenario();
    run.send.mockRejectedValueOnce(new Error("response lost after delivery"));
    expect(await run.run()).toBe("retry");
    run.check.email_attempted_at = new Date(NOW).toISOString();
    expect(await run.run()).toBe("sent");
    expect(run.send.mock.calls[1]).toEqual(run.send.mock.calls[0]);
    run.check.email_attempted_at = new Date(NOW - 24 * 60 * 60_000).toISOString();
    expect(await run.run()).toBe("delivery_abandoned");
    expect(run.send).toHaveBeenCalledTimes(2);
  });

  it("checks the recipient still belongs to the purchase and checks access again before sending", async () => {
    const changed = scenario();
    changed.store.recipient.mockResolvedValueOnce({ email: "changed@example.test", emailIdentityHmac: "not-the-payer" });
    expect(await changed.run()).toBe("skipped");
    expect(changed.send).not.toHaveBeenCalled();

    const stopped = scenario();
    stopped.store.allowed.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await stopped.run()).toBe("skipped");
    expect(stopped.send).not.toHaveBeenCalled();
  });

  it("sends only the count and a result link using a provider idempotency key", async () => {
    const run = scenario();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("WEEKLY_TRACKING_FROM_EMAIL", "alerts@example.test");
    try {
      expect(await runWeeklyTrackingCheck({
        store: run.store, snapshots: run.snapshots, profile: run.profile,
        emailIdentityHmac: () => "verified-hmac", now: () => NOW,
      })).toBe("sent");
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, options] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.resend.com/emails");
      expect(new Headers(options?.headers).get("Idempotency-Key")).toBe(`weekly-tracking/check/${SNAPSHOT}`);
      const body = JSON.parse(String(options?.body));
      expect(body.to).toEqual(["verified@example.test"]);
      expect(body.text).toContain("3 accounts no longer follow");
      expect(body.text).toContain(`/unfollower-tracker?snapshot=${SNAPSHOT}`);
      expect(body.text).not.toContain("profile-id");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
