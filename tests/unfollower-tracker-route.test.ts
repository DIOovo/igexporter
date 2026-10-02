import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { getUnfollowerTrackerStore, TrackingEntitlementRequiredError } from "@/lib/unfollower-tracker/store";
import { createUnfollowerTrackerService } from "@/lib/unfollower-tracker/service";
import { POST } from "@/app/api/unfollower-tracker/start/route";

vi.mock("@/lib/config", () => ({
  ESTIMATED_FOLLOWERS_PAGE_SIZE: 50,
  EXPORT_JOB_MAX_TOTAL_PAGES: 200,
  UNFOLLOWER_SNAPSHOT_MAX_ROWS: 10_000,
  getServerConfig: () => ({ apiKey: "mock-key", maxPages: 100 }),
  getTurnstileSecretKey: () => "turnstile-secret",
}));
vi.mock("@/lib/security/turnstile", () => ({ verifyTurnstileToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/billing/store", () => ({
  BillingConfigurationError: class BillingConfigurationError extends Error {},
  getBillingStore: vi.fn(() => ({ getStatus: vi.fn(async () => ({ remainingRows: 500 })) })),
}));
vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn(async () => ({ cookieSubjectId: "s", subjectId: "s", shouldSetCookie: false })),
  billingCookieHeader: vi.fn(),
}));
vi.mock("@/lib/instagram/profile", () => ({ fetchInstagramProfile: vi.fn() }));
vi.mock("@/lib/unfollower-tracker/store", () => ({
  getUnfollowerTrackerStore: vi.fn(),
  UnfollowerSnapshotAllowanceError: class UnfollowerSnapshotAllowanceError extends Error {},
  UnfollowerSnapshotTooLargeError: class UnfollowerSnapshotTooLargeError extends Error {},
  TrackingEntitlementRequiredError: class TrackingEntitlementRequiredError extends Error {},
  TrackingCapacityExceededError: class TrackingCapacityExceededError extends Error {},
}));
vi.mock("@/lib/unfollower-tracker/service", () => ({ createUnfollowerTrackerService: vi.fn() }));

function request() {
  return new Request("http://localhost/api/unfollower-tracker/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handle: "demo", turnstileToken: "token" }),
  });
}

describe("POST /api/unfollower-tracker/start", () => {
  beforeEach(() => vi.clearAllMocks());

  it("stops after profile preflight for a private account without a follower traversal or snapshot job", async () => {
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      profile: { instagramUserId: "123", handle: "demo", username: "demo", followersCount: 100, isPrivate: true },
      estimate: { estimatedPages: 2, estimatedFollowersCredits: 10, estimatedTotalCredits: 11, estimatedPageSize: 50, estimateIsCapped: false, maxPages: 100 },
    });
    const start = vi.fn();
    vi.mocked(getUnfollowerTrackerStore).mockReturnValue({ start } as never);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ state: "PRIVATE", handle: "demo" });
    expect(start).not.toHaveBeenCalled();
  });

  it("fails safely before creating a job when the stable target id is absent", async () => {
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      profile: { handle: "demo", username: "demo", followersCount: 100, isPrivate: false },
      estimate: { estimatedPages: 2, estimatedFollowersCredits: 10, estimatedTotalCredits: 11, estimatedPageSize: 50, estimateIsCapped: false, maxPages: 100 },
    });
    const start = vi.fn();
    vi.mocked(getUnfollowerTrackerStore).mockReturnValue({ start } as never);
    const response = await POST(request());
    expect(response.status).toBe(502);
    expect(start).not.toHaveBeenCalled();
  });

  it("requires a paid Tracking entitlement before any follower traversal can start", async () => {
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      profile: { instagramUserId: "123", handle: "demo", username: "demo", followersCount: 2_000, isPrivate: false },
      estimate: { estimatedPages: 40, estimatedFollowersCredits: 200, estimatedTotalCredits: 201, estimatedPageSize: 50, estimateIsCapped: false, maxPages: 100 },
    });
    const start = vi.fn(async () => { throw new TrackingEntitlementRequiredError(); });
    vi.mocked(getUnfollowerTrackerStore).mockReturnValue({ start } as never);
    const publicSnapshot = vi.fn();
    vi.mocked(createUnfollowerTrackerService).mockReturnValue({ publicSnapshot } as never);
    const response = await POST(request());
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({
      error: {
        code: "TRACKING_PLAN_REQUIRED",
        message: "A paid Tracking plan is required for identity-level unfollower comparison.",
      },
    });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ profileFollowerCount: 2_000, supportedSnapshotRows: 10_000 }));
    expect(publicSnapshot).not.toHaveBeenCalled();
  });
});
