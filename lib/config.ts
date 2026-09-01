import "server-only";

import { AppError } from "@/lib/socialcrawl/errors";

export const SOCIALCRAWL_BASE_URL = "https://www.socialcrawl.dev/v1";
export const PROFILE_CREDITS = 1;
export const FOLLOWERS_CREDITS_PER_PAGE = 5;

// Verified from a live Followers response on 2026-09-01. This remains an estimate
// because future SocialCrawl behavior may change. Live exports read pagination.page_size.
export const ESTIMATED_FOLLOWERS_PAGE_SIZE = 50;

export const DEFAULT_MAX_PAGES = 10;
export const MAX_RETRIES = 2;
export const REQUEST_TIMEOUT_MS = 8_000;
export const EXPORT_TIME_BUDGET_MS = 45_000;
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
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new AppError("CONFIGURATION_ERROR", 503);
  }
  return secretKey;
}
