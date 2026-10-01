import "server-only";

import { parseTurnstileEnvironment } from "@/lib/security/turnstile-environment";
import { AppError } from "@/lib/socialcrawl/errors";

export const SOCIALCRAWL_BASE_URL = "https://www.socialcrawl.dev/v1";
export const PROFILE_CREDITS = 1;
export const FOLLOWERS_CREDITS_PER_PAGE = 5;

// Verified from a live Followers response on 2026-09-01. This remains an estimate
// because future SocialCrawl behavior may change. Live exports read pagination.page_size.
export const ESTIMATED_FOLLOWERS_PAGE_SIZE = 50;

export const DEFAULT_MAX_PAGES = 100;
export const EXPORT_JOB_MAX_TOTAL_PAGES = 200;
// Product safety cap for identity-level follower snapshots. This is explicit
// rather than inferred from a provider page-size estimate.
export const UNFOLLOWER_SNAPSHOT_MAX_ROWS = 10_000;
export const EXPORT_JOB_PAGES_PER_BATCH = 2;
export const EXPORT_JOB_BATCH_TIME_BUDGET_MS = 40_000;
export const MAX_RETRIES = 2;
export const REQUEST_TIMEOUT_MS = 20_000;
export const EXPORT_TIME_BUDGET_MS = 120_000;
export const TURNSTILE_TIMEOUT_MS = 8_000;

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  if (!/^\d+$/.test(value)) {
    throw new AppError("CONFIGURATION_ERROR", 500);
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError("CONFIGURATION_ERROR", 500);
  }

  return parsed;
}

export function getServerConfig() {
  const apiKey = process.env.SOCIALCRAWL_API_KEY?.trim();
  if (!apiKey) {
    throw new AppError("CONFIGURATION_ERROR", 503);
  }

  return {
    apiKey,
    maxPages: parsePositiveInteger(process.env.INSTAGRAM_EXPORT_MAX_PAGES, DEFAULT_MAX_PAGES),
  };
}

export function getMaxPages(): number {
  return parsePositiveInteger(process.env.INSTAGRAM_EXPORT_MAX_PAGES, DEFAULT_MAX_PAGES);
}

export function getTurnstileSecretKey(): string {
  const environment = parseTurnstileEnvironment(
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT,
  );
  if (!environment) {
    throw new AppError("CONFIGURATION_ERROR", 503);
  }

  const secretKey = environment === "test"
    ? process.env.TURNSTILE_SECRET_KEY_TEST?.trim()
    : environment === "prod"
      ? process.env.TURNSTILE_SECRET_KEY_PROD?.trim()
      : process.env.TURNSTILE_SECRET_KEY?.trim();

  if (!secretKey) {
    throw new AppError("CONFIGURATION_ERROR", 503);
  }
  return secretKey;
}

export function getExportIpHmacSecret(): string {
  const secret = process.env.EXPORT_IP_HMAC_SECRET?.trim();
  if (!secret) {
    throw new AppError("CONFIGURATION_ERROR", 503);
  }
  return secret;
}
