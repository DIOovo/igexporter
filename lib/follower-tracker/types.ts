export interface TrackedAccount {
  id: string;
  billingSubjectId: string;
  instagramHandle: string;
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
  snapshotCount: number;
  snapshots: FollowerSnapshotDto[];
}