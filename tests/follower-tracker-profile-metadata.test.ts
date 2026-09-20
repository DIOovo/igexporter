import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import { FollowerTrackerStoreImpl } from "@/lib/follower-tracker/store";

const migrationUrl = new URL(
  "../supabase/migrations/009_follower_tracker_profile_metadata.sql",
  import.meta.url,
);

describe("Follower Tracker profile metadata migration", () => {
  it("adds nullable display_name and avatar_url columns without rewriting existing rows", async () => {
    const sql = (await readFile(migrationUrl, "utf8")).toLowerCase();

    expect(sql).toContain("alter table public.tracked_accounts");
    expect(sql).toMatch(/add column if not exists display_name text/);
    expect(sql).toMatch(/add column if not exists avatar_url text/);
    expect(sql).not.toMatch(/display_name text\s+not null|avatar_url text\s+not null/);
    expect(sql).not.toMatch(/\b(drop|truncate|delete|update)\b/);
  });
});

describe("FollowerTrackerStoreImpl.updateTrackedAccountProfile", () => {
  it("updates only supplied metadata and the timestamp on an existing account", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: "account-id" }, error: null });
    const select = vi.fn(() => ({ maybeSingle }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    const store = new FollowerTrackerStoreImpl({
      from: vi.fn(() => ({ update })),
    } as never);

    await store.updateTrackedAccountProfile("account-id", {
      displayName: "Updated Name",
    });

    expect(update).toHaveBeenCalledWith({
      display_name: "Updated Name",
      updated_at: expect.any(String),
    });
    expect(eq).toHaveBeenCalledWith("id", "account-id");
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ avatar_url: null }));
  });

  it("does not issue an update when upstream metadata is absent", async () => {
    const from = vi.fn();
    const store = new FollowerTrackerStoreImpl({ from } as never);

    await store.updateTrackedAccountProfile("account-id", {});

    expect(from).not.toHaveBeenCalled();
  });
});
