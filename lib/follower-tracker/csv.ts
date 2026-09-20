import type { FollowerSnapshotDto } from "@/lib/follower-tracker/types";

export const TRACKER_CSV_COLUMNS = ["date", "followers", "following", "posts"] as const;

function protectFormula(value: string): string {
  return /^[\t\r ]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function escapeCsv(value: string | number | null | undefined): string {
  if (value === undefined || value === null) return "";
  const safe = protectFormula(String(value));
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function generateTrackerCsv(snapshots: FollowerSnapshotDto[]): string {
  const rows = snapshots.map((snapshot) => [
    snapshot.createdAt,
    snapshot.followers,
    snapshot.following,
    snapshot.posts,
  ].map(escapeCsv).join(","));

  return `\uFEFF${[TRACKER_CSV_COLUMNS.join(","), ...rows].join("\r\n")}\r\n`;
}