import { describe, expect, it } from "vitest";

import { CHANGE_WINDOWS, computeChange } from "@/lib/follower-tracker/changes";
import type { FollowerSnapshotDto } from "@/lib/follower-tracker/types";

const DAY_MS = 24 * 60 * 60 * 1000;

function snapshot(followers: number, createdAt: string): FollowerSnapshotDto {
  return { followers, following: null, posts: null, createdAt };
}

describe("computeChange", () => {
  it("returns null for an empty history", () => {
    expect(computeChange([], DAY_MS)).toBeNull();
  });

  it("returns null for a single snapshot", () => {
    expect(computeChange([snapshot(100, "2026-09-01T00:00:00Z")], DAY_MS)).toBeNull();
  });

  it("returns null when the only earlier snapshot falls inside the window", () => {
    const snapshots = [
      snapshot(100, "2026-09-02T00:00:00Z"),
      snapshot(120, "2026-09-02T12:00:00Z"),
    ];
    expect(computeChange(snapshots, DAY_MS)).toBeNull();
  });

  it("computes the change against the newest snapshot at or before the cutoff", () => {
    const snapshots = [
      snapshot(200, "2026-09-01T00:00:00Z"),
      snapshot(300, "2026-09-08T00:00:00Z"),
    ];
    expect(computeChange(snapshots, 7 * DAY_MS)).toBe(100);
  });

  it("ignores in-window points and anchors to the first snapshot outside the window", () => {
    const snapshots = [
      snapshot(200, "2026-08-25T00:00:00Z"),
      snapshot(250, "2026-09-04T00:00:00Z"),
      snapshot(300, "2026-09-08T00:00:00Z"),
    ];
    expect(computeChange(snapshots, 7 * DAY_MS)).toBe(100);
  });

  it("exposes 24h, 7 day and 30 day windows", () => {
    expect(CHANGE_WINDOWS.map((window) => window.label)).toEqual([
      "24h change",
      "7 day change",
      "30 day change",
    ]);
  });
});