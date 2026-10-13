import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getTrackerExport } from "@/app/api/follower-tracker/export/route";
import { GET as getTrackedAccounts } from "@/app/api/follower-tracker/accounts/route";
import { GET as getTracker, POST as postTracker } from "@/app/api/follower-tracker/route";
import { getServerConfig } from "@/lib/config";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramProfile, ProfileResponse } from "@/types/instagram";

const subjectId = vi.hoisted(() => "e02b3e12-9062-48d9-b769-2cffb176dd8a");
const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

vi.mock("@/lib/config", () => ({
  getServerConfig: vi.fn(),
}));

vi.mock("@/lib/instagram/profile", () => ({
  fetchInstagramProfile: vi.fn(),
}));

const freeTrackingMock = vi.fn();
vi.mock("@/lib/free-tracking", () => ({ getFreeTrackingEnabled: () => freeTrackingMock() }));

const billingStore = {
  ensureBillingSubject: vi.fn(),
  resolveCanonicalSubject: vi.fn(),
  getStatus: vi.fn(),
};

const trackerStore = {
  findTrackedAccount: vi.fn(),
  createTrackedAccount: vi.fn(),
  countTrackedAccounts: vi.fn(),
  updateTrackedAccountProfile: vi.fn(),
  getLatestSnapshot: vi.fn(),
  insertSnapshot: vi.fn(),
  listSnapshots: vi.fn(),
  listTrackedAccounts: vi.fn(),
};
const trackingStore = { getStatus: vi.fn(), reserveTargetCapacity: vi.fn() };

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...original, getBillingStore: vi.fn(() => billingStore) };
});

vi.mock("@/lib/follower-tracker/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/follower-tracker/store")>();
  return { ...original, getFollowerTrackerStore: vi.fn(() => trackerStore) };
});

vi.mock("@/lib/tracking/store", () => ({
  getTrackingStore: vi.fn(() => trackingStore),
}));

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn().mockResolvedValue({
    cookieSubjectId: subjectId,
    subjectId,
    shouldSetCookie: false,
  }),
  billingCookieHeader: vi.fn(),
}));

function profile(overrides: Partial<InstagramProfile> = {}): InstagramProfile {
  return {
    handle: "instagram",
    username: "instagram",
    followersCount: 1200,
    followingCount: 5,
    postsCount: 10,
    isPrivate: false,
    ...overrides,
  };
}

function profileResponse(): ProfileResponse {
  return {
    profile: profile(),
    estimate: {
      estimatedPages: 24,
      estimatedFollowersCredits: 120,
      estimatedTotalCredits: 121,
      estimatedPageSize: 50,
      estimateIsCapped: false,
      maxPages: 100,
    },
  };
}

function snapshotRow(followersCount: number, createdAt: string) {
  return {
    id: "snapshot-id",
    trackedAccountId: accountId,
    followersCount,
    followingCount: 5,
    postsCount: 10,
    createdAt,
  };
}

function trackedAccount() {
  return {
    id: accountId,
    billingSubjectId: subjectId,
    instagramHandle: "instagram",
    displayName: "Instagram",
    avatarUrl: "https://cdn.example.com/avatar.jpg",
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
  };
}

function postRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/follower-tracker", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function getRequest(path: string): Request {
  return new Request(`http://localhost${path}`, { method: "GET" });
}

describe("POST /api/follower-tracker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    freeTrackingMock.mockResolvedValue(true);
    vi.mocked(getServerConfig).mockReturnValue({ apiKey: "test-api-key", maxPages: 100 });
    billingStore.ensureBillingSubject.mockResolvedValue(undefined);
    billingStore.resolveCanonicalSubject.mockResolvedValue(subjectId);
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_free", capacityLimit: 0 });
    trackingStore.reserveTargetCapacity.mockResolvedValue(undefined);
    trackerStore.findTrackedAccount.mockResolvedValue(null);
    trackerStore.countTrackedAccounts.mockResolvedValue(0);
    trackerStore.getLatestSnapshot.mockResolvedValue(null);
    trackerStore.updateTrackedAccountProfile.mockResolvedValue(undefined);
    trackerStore.createTrackedAccount.mockResolvedValue(trackedAccount());
    trackerStore.insertSnapshot.mockResolvedValue(snapshotRow(1200, "2026-09-01T00:00:00Z"));
    trackerStore.listSnapshots.mockResolvedValue([snapshotRow(1200, "2026-09-01T00:00:00Z")]);
    vi.mocked(fetchInstagramProfile).mockResolvedValue(profileResponse());
  });

  it("records the first snapshot and returns the tracker state for a free user", async () => {
    const response = await postTracker(postRequest({ handle: "@instagram" }));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      handle: "instagram",
      isPro: false,
      firstSnapshot: true,
      snapshotCreated: true,
    });
    expect(body.profile.username).toBe("instagram");
    expect(body.snapshots).toEqual([
      { followers: 1200, following: 5, posts: 10, createdAt: "2026-09-01T00:00:00Z" },
    ]);
    expect(fetchInstagramProfile).toHaveBeenCalledWith("instagram", "test-api-key", 100);
    expect(trackerStore.findTrackedAccount).toHaveBeenCalledWith(subjectId, "instagram");
    expect(trackerStore.insertSnapshot).toHaveBeenCalledWith(accountId, {
      followersCount: 1200,
      followingCount: 5,
      postsCount: 10,
    });
  });

  it("stores avatar and display name returned by the profile request", async () => {
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      ...profileResponse(),
      profile: profile({
        displayName: "Instagram",
        avatarUrl: "https://cdn.example.com/avatar.jpg",
      }),
    });

    const response = await postTracker(postRequest({ handle: "instagram" }));

    expect(response.status).toBe(200);
    expect(trackerStore.updateTrackedAccountProfile).toHaveBeenCalledWith(accountId, {
      displayName: "Instagram",
      avatarUrl: "https://cdn.example.com/avatar.jpg",
    });
  });

  it("reserves monitored-follower capacity for a paid Tracking profile", async () => {
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_pro", capacityLimit: 5_000 });
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      ...profileResponse(),
      profile: profile({ instagramUserId: "ig-123", displayName: "Instagram" }),
    });

    const response = await postTracker(postRequest({ handle: "instagram" }));

    expect(response.status).toBe(200);
    expect(trackingStore.reserveTargetCapacity).toHaveBeenCalledWith({
      subjectId,
      instagramUserId: "ig-123",
      username: "instagram",
      displayName: "Instagram",
      followersCount: 1200,
    });
  });

  it("scopes history lookup to the billing subject (ownership)", async () => {
    trackerStore.findTrackedAccount.mockResolvedValue(null);
    trackerStore.countTrackedAccounts.mockResolvedValue(1);

    const response = await postTracker(postRequest({ handle: "another" }));

    expect(response.status).toBe(402);
    expect(trackerStore.findTrackedAccount).toHaveBeenCalledWith(subjectId, "another");
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });

  it("returns 403 for a private account without creating a snapshot", async () => {
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      ...profileResponse(),
      profile: profile({ isPrivate: true }),
    });

    const response = await postTracker(postRequest({ handle: "instagram" }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "PRIVATE_ACCOUNT" } });
    expect(trackerStore.insertSnapshot).not.toHaveBeenCalled();
    expect(trackerStore.createTrackedAccount).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid username before any profile call", async () => {
    const response = await postTracker(postRequest({ handle: "not a valid handle!" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "INVALID_USERNAME" } });
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });

  it("surfaces upstream errors without fabricating a snapshot", async () => {
    vi.mocked(fetchInstagramProfile).mockRejectedValue(
      new AppError("UPSTREAM_UNAVAILABLE", 503),
    );

    const response = await postTracker(postRequest({ handle: "instagram" }));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "UPSTREAM_UNAVAILABLE" } });
    expect(trackerStore.createTrackedAccount).not.toHaveBeenCalled();
    expect(trackerStore.insertSnapshot).not.toHaveBeenCalled();
  });

  it("blocks free users with 402 when free tracking flag is off", async () => {
    freeTrackingMock.mockResolvedValue(false);
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_free", capacityLimit: 0 });

    const response = await postTracker(postRequest({ handle: "instagram" }));

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ error: { code: "UPGRADE_REQUIRED" } });
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
    expect(trackerStore.insertSnapshot).not.toHaveBeenCalled();
  });

  it("allows paid users to create snapshots when free tracking flag is off", async () => {
    freeTrackingMock.mockResolvedValue(false);
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_pro", capacityLimit: 5_000 });
    vi.mocked(fetchInstagramProfile).mockResolvedValue({
      ...profileResponse(),
      profile: profile({ instagramUserId: "ig-123", displayName: "Instagram" }),
    });

    const response = await postTracker(postRequest({ handle: "instagram" }));

    expect(response.status).toBe(200);
    expect(trackerStore.insertSnapshot).toHaveBeenCalled();
  });
});

describe("GET /api/follower-tracker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    freeTrackingMock.mockResolvedValue(true);
    billingStore.ensureBillingSubject.mockResolvedValue(undefined);
    billingStore.resolveCanonicalSubject.mockResolvedValue(subjectId);
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_free", capacityLimit: 0 });
    trackerStore.findTrackedAccount.mockResolvedValue(trackedAccount());
    trackerStore.listSnapshots.mockResolvedValue([snapshotRow(1200, "2026-09-01T00:00:00Z")]);
  });

  it("returns history scoped to the billing subject without calling SocialCrawl", async () => {
    const response = await getTracker(getRequest("/api/follower-tracker?handle=instagram"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      handle: "instagram",
      found: true,
      displayName: "Instagram",
      avatarUrl: "https://cdn.example.com/avatar.jpg",
      snapshotCount: 1,
    });
    expect(body.snapshots).toEqual([
      { followers: 1200, following: 5, posts: 10, createdAt: "2026-09-01T00:00:00Z" },
    ]);
    expect(trackerStore.findTrackedAccount).toHaveBeenCalledWith(subjectId, "instagram");
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });

  it("reports not found when the account does not belong to the subject", async () => {
    trackerStore.findTrackedAccount.mockResolvedValue(null);
    trackerStore.listSnapshots.mockResolvedValue([]);

    const response = await getTracker(getRequest("/api/follower-tracker?handle=instagram"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ found: false, snapshotCount: 0 });
  });

  it("returns history even when free tracking flag is off (read-only preserved)", async () => {
    freeTrackingMock.mockResolvedValue(false);

    const response = await getTracker(getRequest("/api/follower-tracker?handle=instagram"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      handle: "instagram",
      found: true,
      snapshotCount: 1,
    });
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });
});

describe("GET /api/follower-tracker/accounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    billingStore.ensureBillingSubject.mockResolvedValue(undefined);
    billingStore.resolveCanonicalSubject.mockResolvedValue(subjectId);
    trackerStore.listTrackedAccounts.mockResolvedValue([{
      instagramHandle: "instagram",
      displayName: "Instagram",
      avatarUrl: "https://cdn.example.com/avatar.jpg",
      createdAt: "2026-09-01T00:00:00Z",
      latestSnapshot: {
        followersCount: 1_200,
        createdAt: "2026-09-20T00:00:00Z",
      },
      snapshotCount: 3,
    }]);
  });

  it("lists only the canonical subject's accounts without exposing database identity fields", async () => {
    const response = await getTrackedAccounts(getRequest("/api/follower-tracker/accounts"));

    expect(response.status).toBe(200);
    expect(trackerStore.listTrackedAccounts).toHaveBeenCalledWith(subjectId);
    const body = await response.json();
    expect(body).toEqual({
      accounts: [{
        handle: "instagram",
        displayName: "Instagram",
        avatarUrl: "https://cdn.example.com/avatar.jpg",
        trackedAt: "2026-09-01T00:00:00Z",
        latestFollowers: 1_200,
        lastCheckedAt: "2026-09-20T00:00:00Z",
        snapshotCount: 3,
      }],
    });
    expect(JSON.stringify(body)).not.toMatch(/billing_subject_id|tracked_account_id|accountId|subjectId/);
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });

  it("returns an empty array when the current subject has no tracked accounts", async () => {
    trackerStore.listTrackedAccounts.mockResolvedValue([]);

    const response = await getTrackedAccounts(getRequest("/api/follower-tracker/accounts"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accounts: [] });
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });
});

describe("GET /api/follower-tracker/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    billingStore.ensureBillingSubject.mockResolvedValue(undefined);
    billingStore.resolveCanonicalSubject.mockResolvedValue(subjectId);
    trackerStore.findTrackedAccount.mockResolvedValue(trackedAccount());
    trackerStore.listSnapshots.mockResolvedValue([snapshotRow(1200, "2026-09-01T00:00:00Z")]);
  });

  it("rejects free users with upgrade-required", async () => {
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_free", capacityLimit: 0 });

    const response = await getTrackerExport(getRequest("/api/follower-tracker/export?handle=instagram"));

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ error: { code: "UPGRADE_REQUIRED" } });
    expect(trackerStore.findTrackedAccount).not.toHaveBeenCalled();
  });

  it("returns 404 when no tracked account is found", async () => {
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_pro", capacityLimit: 5_000 });
    trackerStore.findTrackedAccount.mockResolvedValue(null);

    const response = await getTrackerExport(getRequest("/api/follower-tracker/export?handle=instagram"));

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "ACCOUNT_NOT_FOUND" } });
  });

  it("returns a CSV attachment for Pro users without calling SocialCrawl", async () => {
    trackingStore.getStatus.mockResolvedValue({ plan: "tracking_pro", capacityLimit: 5_000 });

    const response = await getTrackerExport(getRequest("/api/follower-tracker/export?handle=instagram"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="instagram-followers-history.csv"',
    );
    const text = await response.text();
    expect(text.replace(/^\uFEFF/, "")).toContain("date,followers,following,posts\r\n");
    expect(text).toContain("2026-09-01T00:00:00Z,1200,5,10");
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });
});
