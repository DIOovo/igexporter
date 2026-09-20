import { describe, expect, it } from "vitest";

import { generateTrackerCsv, TRACKER_CSV_COLUMNS } from "@/lib/follower-tracker/csv";
import type { FollowerSnapshotDto } from "@/lib/follower-tracker/types";

function snapshot(overrides: Partial<FollowerSnapshotDto> = {}): FollowerSnapshotDto {
  return {
    followers: 120,
    following: null,
    posts: null,
    createdAt: "2026-09-01T00:00:00Z",
    ...overrides,
  };
}

describe("generateTrackerCsv", () => {
  it("uses the ordering date,followers,following,posts and a UTF-8 BOM header", () => {
    expect(TRACKER_CSV_COLUMNS).toEqual(["date", "followers", "following", "posts"]);
    expect(generateTrackerCsv([])).toBe("\uFEFFdate,followers,following,posts\r\n");
  });

  it("serializes null following/posts as empty cells", () => {
    const csv = generateTrackerCsv([snapshot()]);
    expect(csv).toBe(
      "\uFEFFdate,followers,following,posts\r\n2026-09-01T00:00:00Z,120,,\r\n",
    );
  });

  it("quotes values containing commas and doubles inner quotes", () => {
    const csv = generateTrackerCsv([snapshot({ createdAt: 'a,b "c"' })]);
    expect(csv).toContain('"a,b ""c""",120,,');
  });

  it("protects spreadsheet formulas from injection", () => {
    const csv = generateTrackerCsv([snapshot({ createdAt: "=1+1" })]);
    expect(csv).toContain("'=1+1,120,,");
  });
});