import type { AppErrorCode, ErrorResponse } from "@/types/instagram";
import { FREE_EXPORT_JOBS_PER_IP_PER_DAY } from "@/lib/export-jobs/constants";

const SAFE_MESSAGES: Record<AppErrorCode, string> = {
  INVALID_USERNAME: "Enter a valid Instagram username or profile URL.",
  BOT_VERIFICATION_REQUIRED: "Complete the verification before starting the export.",
  BOT_VERIFICATION_FAILED: "Verification could not be confirmed. Complete a new challenge and try again.",
  ACCOUNT_NOT_FOUND: "That Instagram account could not be found.",
  PRIVATE_ACCOUNT: "Private Instagram accounts cannot be exported.",
  RATE_LIMITED: "Instagram data is rate limited right now. Please try again shortly.",
  INSUFFICIENT_CREDITS: "The export service is temporarily unavailable. Please try again shortly.",
  ALLOWANCE_EXHAUSTED: "Your follower row allowance is exhausted. Choose a plan to continue exporting.",
  DAILY_EXPORT_LIMIT_REACHED: `You've reached today's export limit. You can start up to ${FREE_EXPORT_JOBS_PER_IP_PER_DAY} new exports per day. Please try again tomorrow.`,
  ACTIVE_EXPORT_JOB_EXISTS: "An export is already in progress. Please resume or wait for it to finish.",
  IP_RATE_LIMIT_UNAVAILABLE: "Export rate limiting is temporarily unavailable. Please try again.",
  UPGRADE_REQUIRED: "Upgrade to Pro to track more than one Instagram account.",
  UPSTREAM_UNAVAILABLE: "Instagram data is temporarily unavailable. Please try again.",
  UPSTREAM_INVALID_RESPONSE: "Instagram data returned an unexpected response. Please try again.",
  EXPORT_FAILED: "The export could not be completed.",
  NETWORK_ERROR: "A network error interrupted the request.",
  CONFIGURATION_ERROR: "The server is not fully configured yet.",
  EXPORT_JOB_NOT_FOUND: "Export job not found.",
  EXPORT_JOB_BUSY: "This export job is already being continued. Try again shortly.",
  EXPORT_JOB_NOT_DOWNLOADABLE: "This export job is not ready to download.",
  INSUFFICIENT_ROW_ALLOWANCE: "More follower-row allowance is required to create or access a complete snapshot for this profile.",
  TRACKING_PLAN_REQUIRED: "A paid Tracking plan is required for identity-level unfollower comparison.",
  TRACKING_CAPACITY_EXCEEDED: "This profile would exceed your monitored follower capacity. Upgrade your Tracking plan or stop tracking another profile.",
  SNAPSHOT_TOO_LARGE: "This profile is currently too large for identity-level unfollower tracking.",
  UNFOLLOWER_ACCESS_DENIED: "You do not have access to this unfollower result.",
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly retryAfter?: number;

  constructor(code: AppErrorCode, status: number, options?: { retryAfter?: number; cause?: unknown }) {
    super(SAFE_MESSAGES[code], { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.retryAfter = options?.retryAfter;
  }
}

export function toErrorResponse(error: unknown): { body: ErrorResponse; status: number; headers?: HeadersInit } {
  const appError = error instanceof AppError
    ? error
    : new AppError("EXPORT_FAILED", 500, { cause: error });

  return {
    body: {
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.retryAfter !== undefined ? { retryAfter: appError.retryAfter } : {}),
      },
    },
    status: appError.status,
    ...(appError.retryAfter !== undefined
      ? { headers: { "Retry-After": String(appError.retryAfter) } }
      : {}),
  };
}
