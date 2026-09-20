import type { BillingPlan } from "@/lib/billing/types";

export type FollowingViewerRow = {
  username: string;
  fullName?: string;
  isVerified?: boolean;
  profileUrl: string;
  avatarUrl?: string;
};

export type FollowingViewerProfile = {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  followingCount: number;
};

export type FollowingViewerCacheRun = {
  id: string;
  handle: string;
  cacheDate: string;
  profile: FollowingViewerProfile;
  status: "active" | "complete" | "failed";
  nextCursor?: string;
  hasMore: boolean;
  uniqueRows: number;
  pagesFetched: number;
  creditsUsed: number;
};

export type FollowingViewerAccess = {
  rowsUnlocked: number;
  verifiedAt?: string;
};

export type FollowingViewerPublicResult = {
  profile: FollowingViewerProfile;
  rows: FollowingViewerRow[];
  rowsUnlocked: number;
  availableCachedRows: number;
  remainingRows: number;
  plan: BillingPlan;
  cacheHit: boolean;
  providerComplete: boolean;
  canLoadMore: boolean;
  nextOffset: number | null;
  csvAvailable: boolean;
};

export type FollowingViewerStore = {
  findTodayRun(handle: string, cacheDate: string): Promise<FollowingViewerCacheRun | null>;
  createRun(input: {
    handle: string;
    cacheDate: string;
    profile: FollowingViewerProfile;
  }): Promise<FollowingViewerCacheRun>;
  getRun(id: string): Promise<FollowingViewerCacheRun | null>;
  authorize(subjectId: string, runId: string): Promise<FollowingViewerAccess>;
  getAccess(subjectId: string, runId: string): Promise<FollowingViewerAccess | null>;
  claim(runId: string, leaseToken: string): Promise<boolean>;
  appendPage(input: {
    runId: string;
    leaseToken: string;
    rows: FollowingViewerRow[];
    nextCursor?: string;
    hasMore: boolean;
    creditsUsed: number;
  }): Promise<FollowingViewerCacheRun>;
  release(runId: string, leaseToken: string): Promise<void>;
  unlock(input: {
    subjectId: string;
    runId: string;
    targetRows: number;
  }): Promise<FollowingViewerAccess>;
  getRows(runId: string, offset: number, limit: number): Promise<FollowingViewerRow[]>;
};
