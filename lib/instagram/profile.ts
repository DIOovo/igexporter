import "server-only";

import {
  ESTIMATED_FOLLOWERS_PAGE_SIZE,
  FOLLOWERS_CREDITS_PER_PAGE,
  PROFILE_CREDITS,
} from "@/lib/config";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { socialCrawlRequest } from "@/lib/socialcrawl/client";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramProfile, ProfileResponse } from "@/types/instagram";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function optionalNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  return typeof value === "boolean" ? value : undefined;
}

function optionalIdentifier(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  return undefined;
}

function upstreamMessage(envelope: Record<string, unknown>): string {
  const candidates = [envelope.message, envelope.error, envelope.code];
  return candidates
    .flatMap((value) => isRecord(value) ? [value.message, value.code] : [value])
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
}

function assertSuccessful(envelope: Record<string, unknown>): void {
  if (envelope.success === true) return;
  const message = upstreamMessage(envelope);
  if (message.includes("private")) throw new AppError("PRIVATE_ACCOUNT", 403);
  if (message.includes("credit") || message.includes("payment")) throw new AppError("INSUFFICIENT_CREDITS", 503);
  if (message.includes("not found") || message.includes("does not exist")) throw new AppError("ACCOUNT_NOT_FOUND", 404);
  throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
}

function mapProfile(data: unknown, handle: string): InstagramProfile {
  if (!isRecord(data) || !isRecord(data.author)) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  const author = data.author;
  const followersCount = optionalNumber(author, "followers");
  const username = optionalString(author, "username");

  if (followersCount === undefined || username === undefined) {
    throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
  }

  return {
    ...(optionalIdentifier(author, "id") ? { instagramUserId: optionalIdentifier(author, "id") } : {}),
    handle,
    username,
    ...(optionalString(author, "display_name") ? { displayName: optionalString(author, "display_name") } : {}),
    ...(optionalString(author, "avatar_url") ? { avatarUrl: optionalString(author, "avatar_url") } : {}),
    ...(optionalString(author, "bio") ? { bio: optionalString(author, "bio") } : {}),
    followersCount,
    ...(optionalNumber(author, "following") !== undefined ? { followingCount: optionalNumber(author, "following") } : {}),
    ...(optionalNumber(author, "posts_count") !== undefined ? { postsCount: optionalNumber(author, "posts_count") } : {}),
    ...(optionalBoolean(author, "verified") !== undefined ? { verified: optionalBoolean(author, "verified") } : {}),
    isPrivate: optionalBoolean(author, "private") ?? false,
    profileUrl: `https://www.instagram.com/${encodeURIComponent(username)}/`,
  };
}

export async function fetchInstagramProfile(
  rawHandle: unknown,
  apiKey: string,
  maxPages: number,
): Promise<ProfileResponse> {
  const handle = normalizeInstagramHandle(rawHandle);
  const query = new URLSearchParams({ handle });
  const envelope = await socialCrawlRequest(`/instagram/profile?${query.toString()}`, { apiKey });
  const envelopeRecord = envelope as unknown as Record<string, unknown>;
  assertSuccessful(envelopeRecord);

  const profile = mapProfile(envelope.data, handle);
  const uncappedPages = Math.ceil(profile.followersCount / ESTIMATED_FOLLOWERS_PAGE_SIZE);
  const estimatedPages = Math.min(uncappedPages, maxPages);

  return {
    profile,
    estimate: {
      estimatedPages,
      estimatedFollowersCredits: estimatedPages * FOLLOWERS_CREDITS_PER_PAGE,
      estimatedTotalCredits: PROFILE_CREDITS + estimatedPages * FOLLOWERS_CREDITS_PER_PAGE,
      estimatedPageSize: ESTIMATED_FOLLOWERS_PAGE_SIZE,
      estimateIsCapped: uncappedPages > maxPages,
      maxPages,
    },
  };
}
