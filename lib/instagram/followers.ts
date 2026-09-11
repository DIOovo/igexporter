import "server-only";

import { EXPORT_TIME_BUDGET_MS } from "@/lib/config";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { fetchInstagramFollowerPage } from "@/lib/instagram/follower-page";
import { AppError } from "@/lib/socialcrawl/errors";
import type { FollowersExportResult, InstagramFollower } from "@/types/instagram";
import type { SocialCrawlEnvelope } from "@/types/socialcrawl";

interface FetchFollowersOptions {
  apiKey?: string;
  deadline?: number;
  maxRows?: number;
  now?: () => number;
  fetchPage?: (path: string, deadline: number) => Promise<SocialCrawlEnvelope>;
}

export async function fetchInstagramFollowers(
  rawHandle: unknown,
  maxPages: number,
  options: FetchFollowersOptions = {},
): Promise<FollowersExportResult> {
  const handle = normalizeInstagramHandle(rawHandle);
  if (!Number.isSafeInteger(maxPages) || maxPages <= 0) {
    throw new AppError("CONFIGURATION_ERROR", 500);
  }
  if (options.maxRows !== undefined && (!Number.isSafeInteger(options.maxRows) || options.maxRows <= 0)) {
    throw new AppError("CONFIGURATION_ERROR", 500);
  }

  const now = options.now ?? Date.now;
  const deadline = options.deadline ?? now() + EXPORT_TIME_BUDGET_MS;

  let cursor: string | undefined;
  let pagesFetched = 0;
  let creditsUsed = 0;
  const followers: InstagramFollower[] = [];
  const pageSizes: number[] = [];

  while (pagesFetched < maxPages) {
    if (now() >= deadline) {
      if (followers.length > 0) {
        return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "time_budget" };
      }
      throw new AppError("UPSTREAM_UNAVAILABLE", 503);
    }

    const page = await fetchInstagramFollowerPage({
      handle,
      cursor,
      apiKey: options.apiKey,
      deadline,
      fetchPage: options.fetchPage,
    });

    followers.push(...page.followers);
    pagesFetched += 1;
    pageSizes.push(page.pageSize);
    creditsUsed += page.creditsUsed;

    if (
      options.maxRows !== undefined
      && (followers.length > options.maxRows || (followers.length === options.maxRows && page.hasMore))
    ) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "allowance_limit" };
    }

    if (!page.hasMore) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: false, stopReason: "complete" };
    }

    cursor = page.nextCursor;

    if (pagesFetched >= maxPages) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "max_pages" };
    }

    if (now() >= deadline) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "time_budget" };
    }
  }

  return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "max_pages" };
}