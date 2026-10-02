import type { InstagramFollower } from "@/types/instagram";

export type UnfollowerSnapshotStatus = "ready" | "running" | "complete" | "incomplete" | "failed";
export type UnfollowerUiState =
  | "BASELINE_CREATING"
  | "BASELINE_READY"
  | "TOO_SOON"
  | "CHECKING"
  | "RESULT_READY"
  | "ACCESS_REQUIRED"
  | "INCOMPLETE"
  | "PRIVATE"
  | "FAILED";

export interface UnfollowerTarget {
  id: string;
  instagramUserId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  profileFollowerCount: number;
}

export interface InternalUnfollowerSnapshot {
  id: string;
  targetId: string;
  usageId: string | null;
  status: UnfollowerSnapshotStatus;
  profileFollowerCount: number;
  reservedRows: number;
  uniqueRows: number;
  providerRowsReceived: number;
  duplicateRowsDropped: number;
  quotaRowsSkipped: number;
  pagesFetched: number;
  creditsUsed: number;
  nextCursor: string | null;
  hasMore: boolean;
  maxTotalPages: number;
  stopReason: string | null;
  errorCode: string | null;
  leaseToken: string | null;
  leaseExpiresAt: string | null;
  activeExpiresAt: string;
  createdAt: string;
  completedAt: string | null;
  target: UnfollowerTarget;
}

export interface StartUnfollowerSnapshotResult {
  snapshot: InternalUnfollowerSnapshot;
  kind: "created" | "active" | "shared_active" | "reused" | "unavailable";
}

export type UnfollowerAccessStatus = "pending" | "authorized" | null;

export interface UnfollowerMember extends InstagramFollower {
  instagramUserId: string;
}

export interface UnfollowerResultRow {
  instagramUserId: string;
  username: string;
  fullName: string | null;
  verified: boolean | null;
  profileUrl: string | null;
  avatarUrl: string | null;
  previouslySeen: string;
  currentStatus: "No longer in follower snapshot";
}

export interface PublicUnfollowerSnapshot {
  id: string;
  state: UnfollowerUiState;
  status: UnfollowerSnapshotStatus;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  profileFollowerCount: number;
  capturedAt: string | null;
  previousCapturedAt: string | null;
  nextRefreshAt: string | null;
  unfollowerCount: number | null;
  unfollowers: UnfollowerResultRow[];
  csvAvailable: boolean;
  canContinue: boolean;
  reused: boolean;
}

export interface AppendUnfollowerPageInput {
  snapshotId: string;
  leaseToken: string;
  expectedPage: number;
  expectedCursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
  creditsUsed: number;
  rows: UnfollowerMember[];
}
