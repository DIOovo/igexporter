import { describe, expect, it, vi } from "vitest";

import {
  assertCanTrack,
  buildTrackerState,
  recordSnapshot,
  toSnapshotDto,
} from "@/lib/follower-tracker/service";
import type { TrackedAccount } from "@/lib/follower-tracker/types";
import type { InstagramProfile } from "@/types/instagram";

const subjectId = "11111111-1111-4111-8111-111111111111";
const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const september20 = new Date("2026-09-20T12:00:00.000Z");

function account(overrides: Partial<TrackedAccount> = {}): TrackedAccount {
  return {
    id: accountId,
    billingSubjectId: subjectId,
    instagramHandle: "instagram",
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    ...overrides,
  };
}

function profile(overrides: Partial<InstagramProfile> = {}): InstagramProfile {
  return {
    handle: "instagram",
    username: "instagram",
    followersCount: 120,
    followingCount: 10,
    postsCount: 20,
    isPrivate: false,
    ...overrides,
  };
}

function snapshot(followers: number, createdAt: string) {
  return {
    id: crypto.randomUUID(),
    trackedAccountId: accountId,
    followersCount: followers,
    followingCount: 10,
    postsCount: 20,
    createdAt,
  };
}

function makeStore() {
  return {
    findTrackedAccount: vi.fn(),
    createTrackedAccount: vi.fn(),
    countTrackedAccounts: vi.fn(),
    updateTrackedAccountProfile: vi.fn(),
    getLatestSnapshot: vi.fn(),
    insertSnapshot: vi.fn(),
    listSnapshots: vi.fn(),
  };
}

describe("assertCanTrack", () => {
  it("returns null and allows a free user's first account", async () => {
    const store = makeStore();
    store.findTrackedAccount.mockResolvedValue(null);
    store.countTrackedAccounts.mockResolvedValue(0);

    const result = await assertCanTrack(store, subjectId, "instagram", false);

    expect(result).toBeNull();
    expect(store.countTrackedAccounts).toHaveBeenCalledWith(subjectId);
  });

  it("rejects a free user trying a second different account with upgrade-required", async () => {
    const store = makeStore();
    store.findTrackedAccount.mockResolvedValue(null);
    store.countTrackedAccounts.mockResolvedValue(1);

    await expect(assertCanTrack(store, subjectId, "other", false))
      .rejects.toMatchObject({ code: "UPGRADE_REQUIRED", status: 402 });
  });

  it("allows a Pro user to track multiple accounts without a count check", async () => {
    const store = makeStore();
    store.findTrackedAccount.mockResolvedValue(null);

    const result = await assertCanTrack(store, subjectId, "other", true);

    expect(result).toBeNull();
    expect(store.countTrackedAccounts).not.toHaveBeenCalled();
  });

  it("reuses an existing tracked account for the same subject and handle", async () => {
    const existing = account();
    const store = makeStore();
    store.findTrackedAccount.mockResolvedValue(existing);

    const result = await assertCanTrack(store, subjectId, "instagram", false);

    expect(result).toBe(existing);
    expect(store.countTrackedAccounts).not.toHaveBeenCalled();
  });
});

describe("recordSnapshot", () => {
  it("creates the first snapshot for a new account", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(null);
    store.insertSnapshot.mockResolvedValue(snapshot(120, "2026-09-01T00:00:00Z"));
    store.listSnapshots.mockResolvedValue([snapshot(120, "2026-09-01T00:00:00Z")]);
    store.createTrackedAccount.mockResolvedValue(account());

    const result = await recordSnapshot(store, null, subjectId, "instagram", profile(), september20);

    expect(store.createTrackedAccount).toHaveBeenCalledWith(subjectId, "instagram");
    expect(store.updateTrackedAccountProfile).not.toHaveBeenCalled();
    expect(store.insertSnapshot).toHaveBeenCalledWith(accountId, {
      followersCount: 120,
      followingCount: 10,
      postsCount: 20,
    });
    expect(result.snapshotCreated).toBe(true);
    expect(result.snapshots).toHaveLength(1);
  });

  it("dedupes an unchanged snapshot on the same UTC calendar day", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:01:00Z"));
    store.listSnapshots.mockResolvedValue([snapshot(120, "2026-09-20T00:01:00Z")]);

    const result = await recordSnapshot(store, account(), subjectId, "instagram", profile(), september20);

    expect(store.insertSnapshot).not.toHaveBeenCalled();
    expect(result.snapshotCreated).toBe(false);
    expect(result.snapshots).toHaveLength(1);
  });

  it("persists profile metadata returned by an explicit Track request", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:00:00Z"));
    store.listSnapshots.mockResolvedValue([snapshot(120, "2026-09-20T00:00:00Z")]);

    await recordSnapshot(store, account(), subjectId, "instagram", profile({
      displayName: "Instagram",
      avatarUrl: "https://cdn.example.com/new-avatar.jpg",
    }), september20);

    expect(store.updateTrackedAccountProfile).toHaveBeenCalledWith(accountId, {
      displayName: "Instagram",
      avatarUrl: "https://cdn.example.com/new-avatar.jpg",
    });
    expect(store.insertSnapshot).not.toHaveBeenCalled();
  });

  it("does not clear a saved avatar when the upstream profile omits avatarUrl", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:00:00Z"));
    store.listSnapshots.mockResolvedValue([snapshot(120, "2026-09-20T00:00:00Z")]);

    await recordSnapshot(store, account({
      avatarUrl: "https://cdn.example.com/existing-avatar.jpg",
    }), subjectId, "instagram", profile({ displayName: "Updated Name" }), september20);

    expect(store.updateTrackedAccountProfile).toHaveBeenCalledWith(accountId, {
      displayName: "Updated Name",
    });
    expect(store.updateTrackedAccountProfile).not.toHaveBeenCalledWith(
      accountId,
      expect.objectContaining({ avatarUrl: expect.anything() }),
    );
  });

  it("refreshes saved metadata when the same account is tracked again", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:00:00Z"));
    store.listSnapshots.mockResolvedValue([snapshot(120, "2026-09-20T00:00:00Z")]);

    await recordSnapshot(store, account({
      displayName: "Old Name",
      avatarUrl: "https://cdn.example.com/old.jpg",
    }), subjectId, "instagram", profile({
      displayName: "New Name",
      avatarUrl: "https://cdn.example.com/new.jpg",
    }), september20);

    expect(store.updateTrackedAccountProfile).toHaveBeenCalledWith(accountId, {
      displayName: "New Name",
      avatarUrl: "https://cdn.example.com/new.jpg",
    });
  });

  it("records a new snapshot when the follower count changes on the same UTC day", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:00:00Z"));
    store.insertSnapshot.mockResolvedValue(snapshot(136, "2026-09-20T12:00:00Z"));
    store.listSnapshots.mockResolvedValue([
      snapshot(120, "2026-09-20T00:00:00Z"),
      snapshot(136, "2026-09-20T12:00:00Z"),
    ]);

    const result = await recordSnapshot(
      store,
      account(),
      subjectId,
      "instagram",
      profile({ followersCount: 136 }),
      september20,
    );

    expect(store.insertSnapshot).toHaveBeenCalledWith(accountId, {
      followersCount: 136,
      followingCount: 10,
      postsCount: 20,
    });
    expect(result.snapshotCreated).toBe(true);
    expect(result.snapshots).toHaveLength(2);
  });

  it("records a new snapshot when the following count changes on the same UTC day", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:00:00Z"));
    store.insertSnapshot.mockResolvedValue({
      ...snapshot(120, "2026-09-20T12:00:00Z"),
      followingCount: 11,
    });
    store.listSnapshots.mockResolvedValue([]);

    const result = await recordSnapshot(
      store,
      account(),
      subjectId,
      "instagram",
      profile({ followingCount: 11 }),
      september20,
    );

    expect(store.insertSnapshot).toHaveBeenCalledWith(accountId, {
      followersCount: 120,
      followingCount: 11,
      postsCount: 20,
    });
    expect(result.snapshotCreated).toBe(true);
  });

  it("records a new snapshot when the posts count changes on the same UTC day", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T00:00:00Z"));
    store.insertSnapshot.mockResolvedValue({
      ...snapshot(120, "2026-09-20T12:00:00Z"),
      postsCount: 21,
    });
    store.listSnapshots.mockResolvedValue([]);

    const result = await recordSnapshot(
      store,
      account(),
      subjectId,
      "instagram",
      profile({ postsCount: 21 }),
      september20,
    );

    expect(store.insertSnapshot).toHaveBeenCalledWith(accountId, {
      followersCount: 120,
      followingCount: 10,
      postsCount: 21,
    });
    expect(result.snapshotCreated).toBe(true);
  });

  it("records an unchanged snapshot after crossing a UTC calendar-day boundary", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T23:59:59.999Z"));
    store.insertSnapshot.mockResolvedValue(snapshot(120, "2026-09-21T00:00:00.000Z"));
    store.listSnapshots.mockResolvedValue([]);

    const result = await recordSnapshot(
      store,
      account(),
      subjectId,
      "instagram",
      profile(),
      new Date("2026-09-21T00:00:00.000Z"),
    );

    expect(store.insertSnapshot).toHaveBeenCalledOnce();
    expect(result.snapshotCreated).toBe(true);
  });

  it("records a changed snapshot after crossing a UTC calendar-day boundary", async () => {
    const store = makeStore();
    store.getLatestSnapshot.mockResolvedValue(snapshot(120, "2026-09-20T23:59:59.999Z"));
    store.insertSnapshot.mockResolvedValue(snapshot(121, "2026-09-21T00:00:00.000Z"));
    store.listSnapshots.mockResolvedValue([]);

    const result = await recordSnapshot(
      store,
      account(),
      subjectId,
      "instagram",
      profile({ followersCount: 121 }),
      new Date("2026-09-21T00:00:00.000Z"),
    );

    expect(store.insertSnapshot).toHaveBeenCalledWith(accountId, {
      followersCount: 121,
      followingCount: 10,
      postsCount: 20,
    });
    expect(result.snapshotCreated).toBe(true);
  });

  it("keeps at most one unchanged snapshot per checked UTC day across multiple days", async () => {
    const store = makeStore();
    const persisted: ReturnType<typeof snapshot>[] = [];
    let checkedAt = "2026-09-20T08:00:00.000Z";

    store.getLatestSnapshot.mockImplementation(async () => persisted.at(-1) ?? null);
    store.insertSnapshot.mockImplementation(async (_accountId, values) => {
      const inserted = {
        ...snapshot(values.followersCount, checkedAt),
        followingCount: values.followingCount,
        postsCount: values.postsCount,
      };
      persisted.push(inserted);
      return inserted;
    });
    store.listSnapshots.mockImplementation(async () => [...persisted]);

    for (const date of [
      "2026-09-20T08:00:00.000Z",
      "2026-09-20T18:00:00.000Z",
      "2026-09-21T08:00:00.000Z",
      "2026-09-21T18:00:00.000Z",
      "2026-09-23T08:00:00.000Z",
    ]) {
      checkedAt = date;
      await recordSnapshot(
        store,
        account(),
        subjectId,
        "instagram",
        profile(),
        new Date(date),
      );
    }

    expect(persisted.map((item) => item.createdAt.slice(0, 10))).toEqual([
      "2026-09-20",
      "2026-09-21",
      "2026-09-23",
    ]);
    expect(store.insertSnapshot).toHaveBeenCalledTimes(3);
  });
});

describe("buildTrackerState", () => {
  it("marks firstSnapshot and maps snapshots to public DTOs", () => {
    const snapshots = [snapshot(120, "2026-09-01T00:00:00Z")];
    const state = buildTrackerState({
      handle: "instagram",
      isPro: false,
      profile: profile(),
      snapshots,
      snapshotCreated: true,
    });

    expect(state.firstSnapshot).toBe(true);
    expect(state.snapshotCreated).toBe(true);
    expect(state.snapshots).toEqual([{
      followers: 120,
      following: 10,
      posts: 20,
      createdAt: "2026-09-01T00:00:00Z",
    }]);
    expect(state.profile).toMatchObject({
      username: "instagram",
      followersCount: 120,
      isPrivate: false,
    });
  });

  it("normalizes missing following/posts values to null in DTOs", () => {
    const bare = snapshot(120, "2026-09-01T00:00:00Z");
    const dto = toSnapshotDto({ ...bare, followingCount: null, postsCount: null });

    expect(dto).toEqual({
      followers: 120,
      following: null,
      posts: null,
      createdAt: "2026-09-01T00:00:00Z",
    });
  });
});
