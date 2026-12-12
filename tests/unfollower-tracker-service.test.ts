import { describe, expect, it, vi } from "vitest";

import { createUnfollowerTrackerService, generateUnfollowerCsv } from "@/lib/unfollower-tracker/service";
import { FollowerPaginationIntegrityError } from "@/lib/instagram/follower-page";
import type { UnfollowerTrackerStore } from "@/lib/unfollower-tracker/store";
import type {
  AppendUnfollowerPageInput,
  InternalUnfollowerSnapshot,
  UnfollowerMember,
} from "@/lib/unfollower-tracker/types";

const ID = "11111111-1111-4111-8111-111111111111";

function snapshot(overrides: Partial<InternalUnfollowerSnapshot> = {}): InternalUnfollowerSnapshot {
  return {
    id: ID,
    targetId: "target-1",
    usageId: "usage-1",
    status: "complete",
    profileFollowerCount: 2,
    reservedRows: 500,
    uniqueRows: 2,
    providerRowsReceived: 2,
    duplicateRowsDropped: 0,
    quotaRowsSkipped: 0,
    pagesFetched: 1,
    creditsUsed: 5,
    nextCursor: null,
    hasMore: false,
    maxTotalPages: 200,
    stopReason: "complete",
    errorCode: null,
    leaseToken: null,
    leaseExpiresAt: null,
    activeExpiresAt: "2026-10-01T02:00:00.000Z",
    createdAt: "2026-10-01T00:00:00.000Z",
    completedAt: "2026-10-01T01:00:00.000Z",
    target: {
      id: "target-1",
      instagramUserId: "target-user-1",
      username: "demo",
      displayName: "Demo",
      avatarUrl: null,
      profileFollowerCount: 2,
    },
    ...overrides,
  };
}

function member(id: string, username = `user_${id}`): UnfollowerMember {
  return { instagramUserId: id, username, profileUrl: `https://www.instagram.com/${username}/` };
}

class MemoryStore implements UnfollowerTrackerStore {
  current: InternalUnfollowerSnapshot;
  previous: InternalUnfollowerSnapshot | null = null;
  memberRows = new Map<string, UnfollowerMember[]>();
  releases = 0;
  finalizations = 0;
  accessStatus: "pending" | "authorized" | null;

  constructor(current = snapshot()) {
    this.current = current;
    this.accessStatus = current.status === "complete" ? "authorized" : "pending";
  }
  async start() { return { snapshot: this.current, kind: "created" as const }; }
  async get(id: string) { return id === this.current.id ? this.current : this.previous?.id === id ? this.previous : null; }
  async claim() {
    this.current = { ...this.current, status: "running", leaseToken: "lease", leaseExpiresAt: "2099-01-01T00:00:00Z" };
    return { snapshot: this.current, leaseToken: "lease" };
  }
  async append(input: AppendUnfollowerPageInput) {
    const existing = this.memberRows.get(input.snapshotId) ?? [];
    const ids = new Set(existing.map((row) => row.instagramUserId));
    const unique = input.rows.filter((row) => {
      if (ids.has(row.instagramUserId)) return false;
      ids.add(row.instagramUserId);
      return true;
    });
    this.memberRows.set(input.snapshotId, [...existing, ...unique]);
    this.current = {
      ...this.current,
      uniqueRows: existing.length + unique.length,
      providerRowsReceived: this.current.providerRowsReceived + input.rows.length,
      duplicateRowsDropped: this.current.duplicateRowsDropped + input.rows.length - unique.length,
      pagesFetched: this.current.pagesFetched + 1,
      creditsUsed: this.current.creditsUsed + input.creditsUsed,
      nextCursor: input.hasMore ? input.nextCursor : null,
      hasMore: input.hasMore,
    };
    return this.current;
  }
  async release() { this.releases += 1; }
  async access() { return this.accessStatus; }
  async cleanupExpired() { return 0; }
  async finalize(_id: string, status: "complete" | "incomplete" | "failed", stopReason: string, errorCode?: string) {
    this.finalizations += 1;
    this.current = { ...this.current, status, stopReason, errorCode: errorCode ?? null, completedAt: "2026-10-01T01:00:00Z", leaseToken: null, leaseExpiresAt: null };
    if (status === "complete") this.accessStatus = "authorized";
    else {
      this.accessStatus = null;
      this.memberRows.delete(this.current.id);
    }
    return this.current;
  }
  async previousComplete() { return this.previous; }
  async members(id: string) { return this.memberRows.get(id) ?? []; }
}

function service(store: MemoryStore, fetchFollowerPage = vi.fn()) {
  return createUnfollowerTrackerService({
    store,
    fetchFollowerPage,
    getApiKey: () => "mock-key",
    now: () => Date.parse("2026-10-01T00:00:00Z"),
    pagesPerBatch: 2,
    batchTimeBudgetMs: 40_000,
  });
}

describe("Unfollower Tracker snapshot correctness", () => {
  it("counts only missing stable identities from two complete, authorized snapshots for a weekly email", async () => {
    const store = new MemoryStore();
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222" });
    store.memberRows.set(store.previous.id, [member("1", "old_name"), member("2")]);
    store.memberRows.set(store.current.id, [member("1", "new_name")]);
    const tracker = createUnfollowerTrackerService({ store });
    expect(await tracker.countUnfollowers(store.current, "subject")).toBe(1);
    store.accessStatus = null;
    expect(await tracker.countUnfollowers(store.current, "subject")).toBe(0);
    store.accessStatus = "authorized";
    store.previous = { ...store.previous, status: "incomplete" };
    expect(await tracker.countUnfollowers(store.current, "subject")).toBe(0);
  });
  it("treats the first complete snapshot as a baseline, never zero unfollowers", async () => {
    const view = await service(new MemoryStore()).publicSnapshot(ID, "subject-1");
    expect(view.state).toBe("BASELINE_READY");
    expect(view.unfollowerCount).toBeNull();
  });

  it("reports the identity diff instead of the net follower-count decline", async () => {
    const current = snapshot({ profileFollowerCount: 990, uniqueRows: 990 });
    const store = new MemoryStore(current);
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222", profileFollowerCount: 1000, uniqueRows: 1000, completedAt: "2026-09-24T01:00:00Z" });
    const removed = Array.from({ length: 30 }, (_, index) => member(`old-${index}`));
    const retained = Array.from({ length: 970 }, (_, index) => member(`same-${index}`));
    const added = Array.from({ length: 20 }, (_, index) => member(`new-${index}`));
    store.memberRows.set(store.previous.id, [...removed, ...retained]);
    store.memberRows.set(current.id, [...retained, ...added]);
    const view = await service(store).publicSnapshot(ID, "subject-1");
    expect(view.unfollowerCount).toBe(30);
  });

  it("still finds unfollowers when the profile count grows", async () => {
    const store = new MemoryStore(snapshot({ profileFollowerCount: 1050, uniqueRows: 1050 }));
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222", profileFollowerCount: 1000, uniqueRows: 1000, completedAt: "2026-09-24T01:00:00Z" });
    const removed = Array.from({ length: 50 }, (_, index) => member(`old-${index}`));
    const retained = Array.from({ length: 950 }, (_, index) => member(`same-${index}`));
    const added = Array.from({ length: 100 }, (_, index) => member(`new-${index}`));
    store.memberRows.set(store.previous.id, [...removed, ...retained]);
    store.memberRows.set(store.current.id, [...retained, ...added]);
    expect((await service(store).publicSnapshot(ID, "subject-1")).unfollowerCount).toBe(50);
  });

  it("does not calculate a false diff from an incomplete 50-row response", async () => {
    const store = new MemoryStore(snapshot({ status: "incomplete", profileFollowerCount: 5684, uniqueRows: 50, stopReason: "coverage_shortfall" }));
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222", profileFollowerCount: 5684, uniqueRows: 5684, completedAt: "2026-09-24T01:00:00Z" });
    const view = await service(store).publicSnapshot(ID, "subject-1");
    expect(view.state).toBe("INCOMPLETE");
    expect(view.unfollowerCount).toBeNull();
    expect(view.unfollowers).toEqual([]);
  });

  it("does not expose identities or provider diagnostics without subject authorization", async () => {
    const store = new MemoryStore();
    store.accessStatus = null;
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222", completedAt: "2026-09-24T01:00:00Z" });
    store.memberRows.set(store.previous.id, [member("removed")]);
    store.memberRows.set(store.current.id, []);
    const view = await service(store).publicSnapshot(ID, "unauthorized-subject");
    expect(view.state).toBe("ACCESS_REQUIRED");
    expect(view.unfollowerCount).toBeNull();
    expect(view.unfollowers).toEqual([]);
    expect(view.csvAvailable).toBe(false);
    expect(view).not.toHaveProperty("creditsUsed");
    expect(view).not.toHaveProperty("pagesFetched");
    expect(view).not.toHaveProperty("collectedRows");
    expect(view).not.toHaveProperty("stopReason");
  });

  it("rejects unauthorized continue before calling the provider", async () => {
    const store = new MemoryStore(snapshot({ status: "running", completedAt: null }));
    store.accessStatus = null;
    const fetchPage = vi.fn();
    await expect(service(store, fetchPage).continueSnapshot(ID, "unauthorized-subject"))
      .rejects.toMatchObject({ code: "UNFOLLOWER_ACCESS_DENIED", status: 403 });
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("does not treat a username rename as an unfollow when the stable id is unchanged", async () => {
    const store = new MemoryStore();
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222", completedAt: "2026-09-24T01:00:00Z" });
    store.memberRows.set(store.previous.id, [member("stable-1", "old_name")]);
    store.memberRows.set(store.current.id, [member("stable-1", "new_name")]);
    expect((await service(store).publicSnapshot(ID, "subject-1")).unfollowerCount).toBe(0);
  });

  it("deduplicates repeated stable ids while checkpointing", async () => {
    const store = new MemoryStore(snapshot({ status: "ready", profileFollowerCount: 2, uniqueRows: 0, providerRowsReceived: 0, pagesFetched: 0, creditsUsed: 0, hasMore: true, completedAt: null, stopReason: null }));
    const fetchPage = vi.fn(async () => ({ followers: [member("1"), member("1"), member("2")], hasMore: false, nextCursor: undefined, creditsUsed: 5, pageSize: 50 }));
    const completed = await service(store, fetchPage).continueSnapshot(ID, "subject-1");
    expect(completed.status).toBe("complete");
    expect(completed.uniqueRows).toBe(2);
    expect(completed.duplicateRowsDropped).toBe(1);
  });

  it("uses the persisted cursor across pages and fetches at most two pages per continue", async () => {
    const store = new MemoryStore(snapshot({ status: "ready", profileFollowerCount: 3, uniqueRows: 0, providerRowsReceived: 0, pagesFetched: 0, creditsUsed: 0, hasMore: true, completedAt: null, stopReason: null }));
    const cursors: Array<string | undefined> = [];
    const fetchPage = vi.fn(async (options: { cursor?: string }) => {
      cursors.push(options.cursor);
      return cursors.length === 1
        ? { followers: [member("1")], hasMore: true, nextCursor: "cursor-2", creditsUsed: 5, pageSize: 50 }
        : { followers: [member("2")], hasMore: true, nextCursor: "cursor-3", creditsUsed: 5, pageSize: 50 };
    });
    const active = await service(store, fetchPage as never).continueSnapshot(ID, "subject-1");
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(cursors).toEqual([undefined, "cursor-2"]);
    expect(active.nextCursor).toBe("cursor-3");
  });

  it("fails closed when a provider row has no stable identity", async () => {
    const store = new MemoryStore(snapshot({ status: "ready", uniqueRows: 0, pagesFetched: 0, hasMore: true, completedAt: null }));
    const fetchPage = vi.fn(async () => ({ followers: [{ username: "missing_id" }], hasMore: false, nextCursor: undefined, creditsUsed: 5, pageSize: 50 }));
    const result = await service(store, fetchPage).continueSnapshot(ID, "subject-1");
    expect(result.status).toBe("failed");
    expect(result.stopReason).toBe("stable_identity_unavailable");
    expect(store.memberRows.get(ID)).toBeUndefined();
    expect(store.accessStatus).toBeNull();
  });

  it("releases terminal integrity failures and clears persisted members", async () => {
    const store = new MemoryStore(snapshot({ status: "ready", profileFollowerCount: 2_000, reservedRows: 2_000, uniqueRows: 800, providerRowsReceived: 800, pagesFetched: 16, hasMore: true, nextCursor: "cursor-17", completedAt: null }));
    store.memberRows.set(ID, [member("saved")]);
    const fetchPage = vi.fn(async () => { throw new FollowerPaginationIntegrityError(); });
    const result = await service(store, fetchPage).continueSnapshot(ID, "subject-1");
    expect(result.status).toBe("incomplete");
    expect(result.stopReason).toBe("pagination_integrity");
    expect(store.memberRows.has(ID)).toBe(false);
    expect(store.accessStatus).toBeNull();
  });

  it("releases the lease without mutating a previous good snapshot on retryable failure", async () => {
    const store = new MemoryStore(snapshot({ status: "ready", profileFollowerCount: 2_000, reservedRows: 2_000, uniqueRows: 800, providerRowsReceived: 800, pagesFetched: 16, hasMore: true, nextCursor: "cursor-17", completedAt: null }));
    store.memberRows.set(ID, [member("saved")]);
    store.previous = snapshot({ id: "22222222-2222-4222-8222-222222222222", completedAt: "2026-09-24T01:00:00Z" });
    const fetchPage = vi.fn(async () => { throw new Error("network"); });
    await expect(service(store, fetchPage).continueSnapshot(ID, "subject-1")).rejects.toThrow("network");
    expect(store.releases).toBe(1);
    expect(store.current.status).toBe("running");
    expect(store.current.uniqueRows).toBe(800);
    expect(store.current.nextCursor).toBe("cursor-17");
    expect(store.memberRows.get(ID)).toEqual([member("saved")]);
    expect(store.previous.status).toBe("complete");
    expect(store.finalizations).toBe(0);
  });

  it("keeps the conservative greater-than-or-equal completeness rule when no rows were skipped", async () => {
    const above = new MemoryStore(snapshot({ status: "running", profileFollowerCount: 4_853, uniqueRows: 4_854, hasMore: false, completedAt: null }));
    const below = new MemoryStore(snapshot({ status: "running", profileFollowerCount: 4_853, uniqueRows: 4_852, hasMore: false, completedAt: null }));
    expect((await service(above).continueSnapshot(ID, "subject-1")).status).toBe("complete");
    expect((await service(below).continueSnapshot(ID, "subject-1")).status).toBe("incomplete");
    expect(below.memberRows.get(ID)).toBeUndefined();
  });

  it("never completes when the provider page overflowed the reserved snapshot capacity", async () => {
    const store = new MemoryStore(snapshot({
      status: "running",
      profileFollowerCount: 4_853,
      reservedRows: 4_853,
      uniqueRows: 4_853,
      quotaRowsSkipped: 1,
      hasMore: false,
      completedAt: null,
    }));
    store.memberRows.set(ID, [member("saved")]);
    const result = await service(store).continueSnapshot(ID, "subject-1");
    expect(result.status).toBe("incomplete");
    expect(result.stopReason).toBe("quota_rows_skipped");
    expect(store.memberRows.has(ID)).toBe(false);
  });

  it("exports only real diff rows with spreadsheet formula protection", () => {
    const csv = generateUnfollowerCsv([{ instagramUserId: "1", username: "=SUM(A1)", fullName: null, verified: false, profileUrl: null, avatarUrl: null, previouslySeen: "2026-09-24T00:00:00Z", currentStatus: "No longer in follower snapshot" }]);
    expect(csv).toContain("'=SUM(A1)");
    expect(csv.split("\r\n")).toHaveLength(3);
  });
});
