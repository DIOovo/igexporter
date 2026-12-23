import "server-only";

import { readInstagramListPageCoverage, type InstagramListPageCoverage } from "@/lib/instagram/list-coverage";

import { socialCrawlRequest } from "@/lib/socialcrawl/client";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramFollower } from "@/types/instagram";
import type { SocialCrawlEnvelope, SocialCrawlPagination } from "@/types/socialcrawl";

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

function getIdentifier(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  return undefined;
}

function getBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  return typeof record[key] === "boolean" ? record[key] : undefined;
}

export class FollowerPaginationIntegrityError extends AppError {
  constructor() {
    super("UPSTREAM_INVALID_RESPONSE", 502);
    this.name = "FollowerPaginationIntegrityError";
  }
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
    throw new FollowerPaginationIntegrityError();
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
  const instagramUserId = getIdentifier(source, "id");
  const isPrivate = getBoolean(source, "private");
  const followersCount = getNumber(source, "followers");

  return {
    ...(instagramUserId !== undefined ? { instagramUserId } : {}),
    ...(isPrivate !== undefined ? { isPrivate } : {}),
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

export interface InstagramFollowerPage extends InstagramListPageCoverage {
  followers: InstagramFollower[];
  truncated?: boolean;
  hasMore: boolean;
  nextCursor: string | undefined;
  creditsUsed: number;
  pageSize: number;
}

export interface FetchInstagramFollowerPageOptions {
  handle: string;
  cursor?: string;
  apiKey?: string;
  deadline: number;
  diagnosticContext?: { jobId?: string };
  fetchPage?: (path: string, pageDeadline: number) => Promise<SocialCrawlEnvelope>;
}

export async function fetchInstagramFollowerPage(
  options: FetchInstagramFollowerPageOptions,
): Promise<InstagramFollowerPage> {
  const fetchPage = options.fetchPage ?? ((path: string, pageDeadline: number) => {
    if (!options.apiKey) throw new AppError("CONFIGURATION_ERROR", 500);
    return socialCrawlRequest(path, {
      apiKey: options.apiKey,
      deadline: pageDeadline,
      diagnostics: {
        ...options.diagnosticContext,
        handle: options.handle,
        coverage: "full",
        cursorPresent: options.cursor !== undefined,
      },
    });
  });

  const query = new URLSearchParams({ handle: options.handle, coverage: "full" });
  if (options.cursor !== undefined) query.set("cursor", options.cursor);

  const envelope = await fetchPage(`/instagram/followers?${query.toString()}`, options.deadline);
  assertSuccessful(envelope);

  const followers = parseItems(envelope.data);
  const pagination = parsePagination(envelope.pagination);

  return {
    followers,
    ...readInstagramListPageCoverage(envelope.data),
    ...(isRecord(envelope.data) && envelope.data.truncated === true ? { truncated: true } : {}),
    hasMore: pagination.hasMore,
    nextCursor: pagination.nextCursor,
    creditsUsed:
      typeof envelope.credits_used === "number" && Number.isFinite(envelope.credits_used)
        ? envelope.credits_used
        : 0,
    pageSize: pagination.pageSize,
  };
}
