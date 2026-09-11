import "server-only";

import { EXPORT_TIME_BUDGET_MS } from "@/lib/config";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { socialCrawlRequest } from "@/lib/socialcrawl/client";
import { AppError } from "@/lib/socialcrawl/errors";
import type { FollowersExportResult, InstagramFollower } from "@/types/instagram";
import type { SocialCrawlEnvelope, SocialCrawlPagination } from "@/types/socialcrawl";

interface FetchFollowersOptions {
  apiKey?: string;
  deadline?: number;
  maxRows?: number;
  now?: () => number;
  fetchPage?: (path: string, deadline: number) => Promise<SocialCrawlEnvelope>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

function getNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function getBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  return typeof record[key] === "boolean" ? record[key] : undefined;
}

function parsePagination(value: unknown): SocialCrawlPagination {
  if (!isRecord(value) || typeof value.has_more !== "boolean") {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  const pageSize = value.page_size;
  if (typeof pageSize !== "number" || !Number.isFinite(pageSize) || pageSize <= 0) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  const nextCursor = typeof value.next_cursor === "string" && value.next_cursor.length > 0
    ? value.next_cursor
    : undefined;

  if (value.has_more && !nextCursor) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  return { hasMore: value.has_more, nextCursor, pageSize };
}

function mapFollower(item: unknown): InstagramFollower {
  if (!isRecord(item)) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  if (!isRecord(item.author)) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  const source = item.author;
  const username = getString(source, "username");
  if (!username) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  const profileUrl = `https://www.instagram.com/${encodeURIComponent(username)}/`;
  const fullName = getString(source, "display_name");
  const avatarUrl = getString(source, "avatar_url");
  const verified = getBoolean(source, "verified");
  const followersCount = getNumber(source, "followers");

  return {
    username,
    ...(fullName ? { fullName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(verified !== undefined ? { verified } : {}),
    profileUrl,
    ...(followersCount !== undefined ? { followersCount } : {}),
  };
}

function parseItems(data: unknown): InstagramFollower[] {
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }
  return data.items.map(mapFollower);
}

function assertSuccessful(envelope: SocialCrawlEnvelope): void {
  if (envelope.success) return;
  const text = [envelope.message, envelope.error, envelope.code]
    .map((value) => isRecord(value) ? `${value.message ?? ""} ${value.code ?? ""}` : String(value ?? ""))
    .join(" ")
    .toLowerCase();
  if (text.includes("private")) throw new AppError("PRIVATE_ACCOUNT", 403);
  if (text.includes("credit") || text.includes("payment")) throw new AppError("INSUFFICIENT_CREDITS", 503);
  if (text.includes("not found")) throw new AppError("ACCOUNT_NOT_FOUND", 404);
  throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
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
  const fetchPage = options.fetchPage ?? ((path: string, pageDeadline: number) => {
    if (!options.apiKey) throw new AppError("CONFIGURATION_ERROR", 500);
    return socialCrawlRequest(path, { apiKey: options.apiKey, deadline: pageDeadline });
  });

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

    const query = new URLSearchParams({ handle });
    if (cursor !== undefined) query.set("cursor", cursor);

    console.log("SocialCrawl page-request", {
      page: pagesFetched + 1,
      hasCursor: cursor !== undefined,
    });
    const envelope = await fetchPage(`/instagram/followers?${query.toString()}`, deadline);
    assertSuccessful(envelope);
    const pageFollowers = parseItems(envelope.data);
    const pagination = parsePagination(envelope.pagination);
    console.log("SocialCrawl pagination debug", {
      hasMore: pagination.hasMore,
      hasNextCursor: pagination.nextCursor !== undefined,
      pageSize: pagination.pageSize,
      itemCount: pageFollowers.length,
    });

    followers.push(...pageFollowers);
    pagesFetched += 1;
    pageSizes.push(pagination.pageSize);
    if (typeof envelope.credits_used === "number" && Number.isFinite(envelope.credits_used)) {
      creditsUsed += envelope.credits_used;
    }

    if (
      options.maxRows !== undefined
      && (followers.length > options.maxRows || (followers.length === options.maxRows && pagination.hasMore))
    ) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "allowance_limit" };
    }

    if (!pagination.hasMore) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: false, stopReason: "complete" };
    }

    cursor = pagination.nextCursor;
    console.log("SocialCrawl cursor-assigned", {
      hasCursor: cursor !== undefined,
    });

    if (pagesFetched >= maxPages) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "max_pages" };
    }

    if (now() >= deadline) {
      return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "time_budget" };
    }
  }

  return { followers, pagesFetched, creditsUsed, pageSizes, partial: true, stopReason: "max_pages" };
}
