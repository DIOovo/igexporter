export interface TrackedAccount {
  id: string;
  billingSubjectId: string;
  instagramHandle: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FollowerSnapshot {
  id: string;
  trackedAccountId: string;
  followersCount: number;
  followingCount: number | null;
  postsCount: number | null;
  createdAt: string;
}

export interface FollowerSnapshotDto {
  followers: number;
  following: number | null;
  posts: number | null;
  createdAt: string;
}

export interface FollowerTrackerProfile {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  followersCount: number;
  followingCount?: number;
  postsCount?: number;
  isPrivate: boolean;
  profileUrl?: string;
}

export interface FollowerTrackerState {
  handle: string;
  isPro: boolean;
  profile: FollowerTrackerProfile;
  snapshots: FollowerSnapshotDto[];
  snapshotCreated: boolean;
  firstSnapshot: boolean;
}

export interface FollowerTrackerHistory {
  handle: string;
  isPro: boolean;
  found: boolean;
  trackedAt: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  snapshotCount: number;
  snapshots: FollowerSnapshotDto[];
}

export interface TrackedAccountSummary {
  instagramHandle: string;
  displayName: string | null;
  avatarUrl: string | null;
  createdAt: string;
  latestSnapshot: {
    followersCount: number;
    createdAt: string;
  } | null;
  snapshotCount: number;
}

export interface TrackedAccountSummaryDto {
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  trackedAt: string;
  latestFollowers: number | null;
  lastCheckedAt: string | null;
  snapshotCount: number;
}
