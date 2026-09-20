import "server-only";

import { socialCrawlRequest } from "@/lib/socialcrawl/client";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramFollower } from "@/types/instagram";
import type { SocialCrawlEnvelope } from "@/types/socialcrawl";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseItems(data: unknown): InstagramFollower[] {
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }
  return data.items.map((item) => {
    if (!isRecord(item) || !isRecord(item.author)) {
      throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
    }
    const source = item.author;
    const username = typeof source.username === "string" ? source.username.trim() : "";
    if (!username) throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
    const fullName =
      typeof source.display_name === "string" && source.display_name.trim()
        ? source.display_name
        : undefined;
    const verified = typeof source.verified === "boolean" ? source.verified : undefined;
    const avatarUrl =
      typeof source.avatar_url === "string" && source.avatar_url.trim()
        ? source.avatar_url
        : undefined;
    return {
      username,
      ...(fullName ? { fullName } : {}),
      ...(verified !== undefined ? { verified } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      profileUrl: `https://www.instagram.com/${encodeURIComponent(username)}/`,
    };
  });
}

export interface InstagramFollowingPage {
  following: InstagramFollower[];
  hasMore: boolean;
  nextCursor?: string;
  pageSize: number;
  creditsUsed: number;
}

export interface FetchInstagramFollowingPageOptions {
  handle: string;
  cursor?: string;
  apiKey?: string;
  deadline: number;
  fetchPage?: (path: string, pageDeadline: number) => Promise<SocialCrawlEnvelope>;
}

export async function fetchInstagramFollowingPage(
  options: FetchInstagramFollowingPageOptions,
): Promise<InstagramFollowingPage> {
  const fetchPage = options.fetchPage ?? ((path: string, pageDeadline: number) => {
    if (!options.apiKey) throw new AppError("CONFIGURATION_ERROR", 500);
    return socialCrawlRequest(path, { apiKey: options.apiKey, deadline: pageDeadline });
  });
  const query = new URLSearchParams({ handle: options.handle, coverage: "full" });
  if (options.cursor !== undefined) query.set("cursor", options.cursor);
  const envelope = await fetchPage(`/instagram/following?${query.toString()}`, options.deadline);
  if (!envelope.success) throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  if (!isRecord(envelope.pagination) || typeof envelope.pagination.has_more !== "boolean") {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }
  const pageSize = envelope.pagination.page_size;
  if (typeof pageSize !== "number" || !Number.isFinite(pageSize) || pageSize <= 0) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }
  const nextCursor =
    typeof envelope.pagination.next_cursor === "string" && envelope.pagination.next_cursor
      ? envelope.pagination.next_cursor
      : undefined;
  if (envelope.pagination.has_more && !nextCursor) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }
  return {
    following: parseItems(envelope.data),
    hasMore: envelope.pagination.has_more,
    nextCursor,
    pageSize,
    creditsUsed:
      typeof envelope.credits_used === "number" && Number.isFinite(envelope.credits_used)
        ? envelope.credits_used
        : 0,
  };
}
