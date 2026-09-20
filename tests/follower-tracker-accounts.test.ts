import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import { FollowerTrackerStoreImpl } from "@/lib/follower-tracker/store";

const subjectId = "11111111-1111-4111-8111-111111111111";

describe("FollowerTrackerStoreImpl.listTrackedAccounts", () => {
  it("scopes accounts to the subject, returns exact counts/latest snapshots, and sorts by recent check", async () => {
    const accountEq = vi.fn().mockResolvedValue({
      data: [
        { id: "account-old", instagram_handle: "older", display_name: null, avatar_url: null, created_at: "2026-09-01T00:00:00Z" },
        { id: "account-new", instagram_handle: "newer", display_name: "Newer Account", avatar_url: "https://cdn.example.com/newer.jpg", created_at: "2026-09-02T00:00:00Z" },
      ],
      error: null,
    });
    const snapshotFixtures = {
      "account-old": {
        data: [{ followers_count: 443, created_at: "2026-09-10T00:00:00Z" }],
        count: 4,
        error: null,
      },
      "account-new": {
        data: [{ followers_count: 12_430, created_at: "2026-09-20T00:00:00Z" }],
        count: 7,
        error: null,
      },
    } as const;
    const snapshotAccountIds: string[] = [];
    const snapshotSelect = vi.fn((_columns: string, options: unknown) => ({
      eq: vi.fn((_field: string, accountId: keyof typeof snapshotFixtures) => {
        snapshotAccountIds.push(accountId);
        return {
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue(snapshotFixtures[accountId]),
          })),
        };
      }),
      options,
    }));
    const from = vi.fn((table: string) => table === "tracked_accounts"
      ? { select: vi.fn(() => ({ eq: accountEq })) }
      : { select: snapshotSelect });
    const store = new FollowerTrackerStoreImpl({ from } as never);

    const accounts = await store.listTrackedAccounts(subjectId);

    expect(accountEq).toHaveBeenCalledWith("billing_subject_id", subjectId);
    expect(snapshotAccountIds).toEqual(["account-old", "account-new"]);
    expect(accounts).toEqual([
      {
        instagramHandle: "newer",
        displayName: "Newer Account",
        avatarUrl: "https://cdn.example.com/newer.jpg",
        createdAt: "2026-09-02T00:00:00Z",
        latestSnapshot: { followersCount: 12_430, createdAt: "2026-09-20T00:00:00Z" },
        snapshotCount: 7,
      },
      {
        instagramHandle: "older",
        displayName: null,
        avatarUrl: null,
        createdAt: "2026-09-01T00:00:00Z",
        latestSnapshot: { followersCount: 443, createdAt: "2026-09-10T00:00:00Z" },
        snapshotCount: 4,
      },
    ]);
    expect(snapshotSelect).toHaveBeenCalledWith(
      "followers_count,created_at",
      { count: "exact" },
    );
  });

  it("does not query snapshots when the subject has no tracked accounts", async () => {
    const snapshotSelect = vi.fn();
    const from = vi.fn((table: string) => table === "tracked_accounts"
      ? { select: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ data: [], error: null }),
      })) }
      : { select: snapshotSelect });
    const store = new FollowerTrackerStoreImpl({ from } as never);

    await expect(store.listTrackedAccounts(subjectId)).resolves.toEqual([]);
    expect(snapshotSelect).not.toHaveBeenCalled();
  });
});

describe("Tracked Accounts client behavior", () => {
  it("loads and refreshes the account list independently from detail reset", async () => {
    const source = await readFile(
      new URL("../components/follower-tracker.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain('fetch("/api/follower-tracker/accounts", { cache: "no-store" })');
    expect(source).toContain("void fetchTrackedAccounts().then");
    expect(source).toContain("Tracked Accounts");
    expect(source).toContain("View history");
    expect(source).toContain("account.displayName");
    expect(source).toContain("account.avatarUrl");
    expect(source).toContain("onError={() => setFailed(true)}");
    expect(source).toContain("<UserCircle");
    expect(source).toMatch(/function resetResult\(\)[\s\S]*?setResult\(null\)[\s\S]*?setPhase\("idle"\)/);
    const resetResult = source.match(/function resetResult\(\) \{([\s\S]*?)\n  \}/)?.[1] ?? "";
    expect(resetResult).not.toContain("setTrackedAccounts");
  });

  it("loads saved history with GET and never POSTs or creates a snapshot from View history", async () => {
    const source = await readFile(
      new URL("../components/follower-tracker.tsx", import.meta.url),
      "utf8",
    );
    const historyHandler = source.match(
      /async function handleViewHistory[\s\S]*?\n  function handleExportCsv/,
    )?.[0] ?? "";

    expect(historyHandler).toContain("/api/follower-tracker?handle=");
    expect(historyHandler).toContain('method: "GET"');
    expect(historyHandler).not.toContain('method: "POST"');
    expect(historyHandler).not.toMatch(/fetchInstagramProfile|recordSnapshot|insertSnapshot/);
  });
});
