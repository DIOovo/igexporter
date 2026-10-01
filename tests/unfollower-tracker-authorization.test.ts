import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getStatus } from "@/app/api/unfollower-tracker/jobs/[snapshotId]/route";
import { POST as continueJob } from "@/app/api/unfollower-tracker/jobs/[snapshotId]/continue/route";
import { GET as download } from "@/app/api/unfollower-tracker/jobs/[snapshotId]/download/route";
import { AppError } from "@/lib/socialcrawl/errors";
import { createUnfollowerTrackerService } from "@/lib/unfollower-tracker/service";
import type { PublicUnfollowerSnapshot } from "@/lib/unfollower-tracker/types";

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn(async () => ({ cookieSubjectId: "subject-b", subjectId: "subject-b", shouldSetCookie: false })),
  billingCookieHeader: vi.fn(),
}));
vi.mock("@/lib/billing/store", () => ({ getBillingStore: vi.fn(() => ({})) }));
vi.mock("@/lib/unfollower-tracker/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/unfollower-tracker/service")>();
  return { ...actual, createUnfollowerTrackerService: vi.fn() };
});

const SNAPSHOT_ID = "11111111-1111-4111-8111-111111111111";
const context = { params: Promise.resolve({ snapshotId: SNAPSHOT_ID }) };

function safeResult(overrides: Partial<PublicUnfollowerSnapshot> = {}): PublicUnfollowerSnapshot {
  return {
    id: SNAPSHOT_ID,
    state: "ACCESS_REQUIRED",
    status: "complete",
    handle: "demo",
    displayName: null,
    avatarUrl: null,
    profileFollowerCount: 2_000,
    capturedAt: "2026-10-01T00:00:00Z",
    previousCapturedAt: "2026-09-24T00:00:00Z",
    nextRefreshAt: "2026-10-02T00:00:00Z",
    unfollowerCount: null,
    unfollowers: [],
    csvAvailable: false,
    canContinue: false,
    reused: false,
    ...overrides,
  };
}

describe("Unfollower Tracker subject authorization routes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not expose identities or internal provider diagnostics from status", async () => {
    const publicSnapshot = vi.fn(async () => safeResult());
    vi.mocked(createUnfollowerTrackerService).mockReturnValue({ cleanupExpired: vi.fn(), publicSnapshot } as never);
    const response = await getStatus(new Request(`http://localhost/api/unfollower-tracker/jobs/${SNAPSHOT_ID}`), context);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ state: "ACCESS_REQUIRED", unfollowers: [], unfollowerCount: null });
    expect(body).not.toHaveProperty("creditsUsed");
    expect(body).not.toHaveProperty("pagesFetched");
    expect(body).not.toHaveProperty("collectedRows");
    expect(body).not.toHaveProperty("usageId");
    expect(publicSnapshot).toHaveBeenCalledWith(SNAPSHOT_ID, "subject-b");
  });

  it("returns 403 instead of a CSV when the current subject has no access", async () => {
    vi.mocked(createUnfollowerTrackerService).mockReturnValue({ publicSnapshot: vi.fn(async () => safeResult()) } as never);
    const response = await download(new Request(`http://localhost/api/unfollower-tracker/jobs/${SNAPSHOT_ID}/download`), context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "UNFOLLOWER_ACCESS_DENIED" } });
  });

  it("rejects unauthorized continue without invoking a provider-facing continuation", async () => {
    const continueSnapshot = vi.fn(async () => { throw new AppError("UNFOLLOWER_ACCESS_DENIED", 403); });
    const publicSnapshot = vi.fn();
    vi.mocked(createUnfollowerTrackerService).mockReturnValue({ continueSnapshot, publicSnapshot } as never);
    const response = await continueJob(new Request(`http://localhost/api/unfollower-tracker/jobs/${SNAPSHOT_ID}/continue`, { method: "POST" }), context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "UNFOLLOWER_ACCESS_DENIED" } });
    expect(continueSnapshot).toHaveBeenCalledWith(SNAPSHOT_ID, "subject-b");
    expect(publicSnapshot).not.toHaveBeenCalled();
  });

  it("returns an authorized complete result and CSV through the same subject-aware path", async () => {
    const authorized = safeResult({
      state: "RESULT_READY",
      unfollowerCount: 1,
      unfollowers: [{
        instagramUserId: "ig-1",
        username: "former_follower",
        fullName: null,
        verified: false,
        profileUrl: null,
        avatarUrl: null,
        previouslySeen: "2026-09-24T00:00:00Z",
        currentStatus: "No longer in follower snapshot",
      }],
      csvAvailable: true,
    });
    vi.mocked(createUnfollowerTrackerService).mockReturnValue({ publicSnapshot: vi.fn(async () => authorized) } as never);
    const response = await download(new Request(`http://localhost/api/unfollower-tracker/jobs/${SNAPSHOT_ID}/download`), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(await response.text()).toContain("former_follower");
  });
});
