import "server-only";

import { AppError } from "@/lib/socialcrawl/errors";
import type {
  FollowerSnapshot,
  FollowerSnapshotDto,
  FollowerTrackerProfile,
  FollowerTrackerState,
  TrackedAccount,
} from "@/lib/follower-tracker/types";
import type { InstagramProfile } from "@/types/instagram";

export const FREE_TRACKED_ACCOUNT_LIMIT = 1;

function utcCalendarDay(value: string | Date): string {
  return new Date(value).toISOString().slice(0, 10);
}

export interface TrackerStoreLike {
  findTrackedAccount(subjectId: string, handle: string): Promise<TrackedAccount | null>;
  createTrackedAccount(subjectId: string, handle: string): Promise<TrackedAccount>;
  countTrackedAccounts(subjectId: string): Promise<number>;
  updateTrackedAccountProfile(
    accountId: string,
    profile: { displayName?: string; avatarUrl?: string },
  ): Promise<void>;
  getLatestSnapshot(accountId: string): Promise<FollowerSnapshot | null>;
  insertSnapshot(
    accountId: string,
    values: { followersCount: number; followingCount: number | null; postsCount: number | null },
  ): Promise<FollowerSnapshot>;
  listSnapshots(accountId: string): Promise<FollowerSnapshot[]>;
}

export async function assertCanTrack(
  store: TrackerStoreLike,
  subjectId: string,
  handle: string,
  isPro: boolean,
): Promise<TrackedAccount | null> {
  const existing = await store.findTrackedAccount(subjectId, handle);
  if (existing) return existing;
  if (!isPro) {
    const count = await store.countTrackedAccounts(subjectId);
    if (count >= FREE_TRACKED_ACCOUNT_LIMIT) {
      throw new AppError("UPGRADE_REQUIRED", 402);
    }
  }
  return null;
}

export async function recordSnapshot(
  store: TrackerStoreLike,
  existing: TrackedAccount | null,
  subjectId: string,
  handle: string,
  profile: InstagramProfile,
  now: Date = new Date(),
): Promise<{ snapshots: FollowerSnapshot[]; snapshotCreated: boolean }> {
  const account = existing ?? await store.createTrackedAccount(subjectId, handle);

  const displayName = profile.displayName?.trim();
  const avatarUrl = profile.avatarUrl?.trim();
  if (displayName || avatarUrl) {
    await store.updateTrackedAccountProfile(account.id, {
      ...(displayName ? { displayName } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    });
  }

  const followersCount = profile.followersCount;
  const followingCount = profile.followingCount ?? null;
  const postsCount = profile.postsCount ?? null;

  const latest = await store.getLatestSnapshot(account.id);
  const unchanged = latest !== null
    && latest.followersCount === followersCount
    && latest.followingCount === followingCount
    && latest.postsCount === postsCount;
  const sameUtcDay = latest !== null
    && utcCalendarDay(latest.createdAt) === utcCalendarDay(now);

  let snapshotCreated = false;
  if (!(sameUtcDay && unchanged)) {
    await store.insertSnapshot(account.id, { followersCount, followingCount, postsCount });
    snapshotCreated = true;
  }

  const snapshots = await store.listSnapshots(account.id);
  return { snapshots, snapshotCreated };
}

export function toSnapshotDto(snapshot: FollowerSnapshot): FollowerSnapshotDto {
  return {
    followers: snapshot.followersCount,
    following: snapshot.followingCount,
    posts: snapshot.postsCount,
    createdAt: snapshot.createdAt,
  };
}

function toTrackerProfile(profile: InstagramProfile): FollowerTrackerProfile {
  return {
    username: profile.username,
    ...(profile.displayName ? { displayName: profile.displayName } : {}),
    ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
    followersCount: profile.followersCount,
    ...(profile.followingCount !== undefined ? { followingCount: profile.followingCount } : {}),
    ...(profile.postsCount !== undefined ? { postsCount: profile.postsCount } : {}),
    isPrivate: profile.isPrivate,
    ...(profile.profileUrl ? { profileUrl: profile.profileUrl } : {}),
  };
}

export function buildTrackerState(input: {
  handle: string;
  isPro: boolean;
  profile: InstagramProfile;
  snapshots: FollowerSnapshot[];
  snapshotCreated: boolean;
}): FollowerTrackerState {
  const snapshots = input.snapshots.map(toSnapshotDto);
  return {
    handle: input.handle,
    isPro: input.isPro,
    profile: toTrackerProfile(input.profile),
    snapshots,
    snapshotCreated: input.snapshotCreated,
    firstSnapshot: snapshots.length === 1,
  };
}
