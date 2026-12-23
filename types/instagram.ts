export type StopReason =
  | "complete"
  | "max_pages"
  | "time_budget"
  | "allowance_limit"
  | "upstream_error";

export interface InstagramProfile {
  instagramUserId?: string;
  handle: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  followersCount: number;
  followingCount?: number;
  postsCount?: number;
  verified?: boolean;
  isPrivate: boolean;
  profileUrl?: string;
}

export interface ProfileEstimate {
  estimatedPages: number;
  estimatedFollowersCredits: number;
  estimatedTotalCredits: number;
  estimatedPageSize: number;
  estimateIsCapped: boolean;
  maxPages: number;
}

export interface ProfileResponse {
  profile: InstagramProfile;
  estimate: ProfileEstimate;
}

export interface InstagramFollower {
  instagramUserId?: string;
  isPrivate?: boolean;
  username: string;
  fullName?: string;
  avatarUrl?: string;
  verified?: boolean;
  profileUrl?: string;
  followersCount?: number;
}

export interface FollowersExportResult {
  followers: InstagramFollower[];
  pagesFetched: number;
  creditsUsed: number;
  pageSizes: number[];
  partial: boolean;
  stopReason: StopReason;
}

export type AppErrorCode =
  | "INVALID_USERNAME"
  | "BOT_VERIFICATION_REQUIRED"
  | "BOT_VERIFICATION_FAILED"
  | "ACCOUNT_NOT_FOUND"
  | "PRIVATE_ACCOUNT"
  | "RATE_LIMITED"
  | "INSUFFICIENT_CREDITS"
  | "ALLOWANCE_EXHAUSTED"
  | "DAILY_EXPORT_LIMIT_REACHED"
  | "ACTIVE_EXPORT_JOB_EXISTS"
  | "IP_RATE_LIMIT_UNAVAILABLE"
  | "UPGRADE_REQUIRED"
  | "UPSTREAM_UNAVAILABLE"
  | "UPSTREAM_INVALID_RESPONSE"
  | "EXPORT_FAILED"
  | "NETWORK_ERROR"
  | "CONFIGURATION_ERROR"
  | "EXPORT_JOB_NOT_FOUND"
  | "EXPORT_JOB_BUSY"
  | "EXPORT_JOB_NOT_DOWNLOADABLE"
  | "INSUFFICIENT_ROW_ALLOWANCE"
  | "TRACKING_PLAN_REQUIRED"
  | "TRACKING_CAPACITY_EXCEEDED"
  | "SNAPSHOT_TOO_LARGE"
  | "UNFOLLOWER_ACCESS_DENIED";

export interface ErrorResponse {
  error: {
    code: AppErrorCode;
    message: string;
    retryAfter?: number;
  };
}
