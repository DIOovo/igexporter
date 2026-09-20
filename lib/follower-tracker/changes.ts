import type { FollowerSnapshotDto } from "@/lib/follower-tracker/types";

export const CHANGE_WINDOWS = [
  { key: "24h", label: "24h change", durationMs: 24 * 60 * 60 * 1000 },
  { key: "7d", label: "7 day change", durationMs: 7 * 24 * 60 * 60 * 1000 },
  { key: "30d", label: "30 day change", durationMs: 30 * 24 * 60 * 60 * 1000 },
] as const;

export type ChangeWindowKey = (typeof CHANGE_WINDOWS)[number]["key"];

export function computeChange(
  snapshots: FollowerSnapshotDto[],
  durationMs: number,
): number | null {
  if (snapshots.length === 0) return null;
  const latest = snapshots[snapshots.length - 1];
  const latestTime = Date.parse(latest.createdAt);
  if (Number.isNaN(latestTime)) return null;
  const cutoff = latestTime - durationMs;

  for (let i = snapshots.length - 2; i >= 0; i -= 1) {
    const time = Date.parse(snapshots[i].createdAt);
    if (Number.isNaN(time)) continue;
    if (time <= cutoff) {
      return latest.followers - snapshots[i].followers;
    }
  }

  return null;
}