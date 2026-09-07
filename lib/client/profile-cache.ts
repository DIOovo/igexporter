import type { InstagramProfile, ProfileEstimate, ProfileResponse } from "@/types/instagram";

export const PROFILE_CACHE_KEY = "igexporter:last-profile";
export const PROFILE_CACHE_VERSION = 1;
export const PROFILE_CACHE_TTL_MS = 30 * 60 * 1000;

type ProfileCacheStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface ProfileCacheEntry {
  version: typeof PROFILE_CACHE_VERSION;
  savedAt: number;
  profile: ProfileResponse;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function isOptionalBoolean(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === "boolean";
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isOptionalNonNegativeInteger(value: unknown): value is number | undefined {
  return value === undefined || isNonNegativeInteger(value);
}

function isInstagramProfile(value: unknown): value is InstagramProfile {
  if (!isRecord(value)) return false;

  return typeof value.handle === "string"
    && value.handle.length > 0
    && typeof value.username === "string"
    && value.username.length > 0
    && isOptionalString(value.displayName)
    && isOptionalString(value.avatarUrl)
    && isOptionalString(value.bio)
    && isNonNegativeInteger(value.followersCount)
    && isOptionalNonNegativeInteger(value.followingCount)
    && isOptionalNonNegativeInteger(value.postsCount)
    && isOptionalBoolean(value.verified)
    && typeof value.isPrivate === "boolean"
    && isOptionalString(value.profileUrl);
}

function isProfileEstimate(value: unknown): value is ProfileEstimate {
  if (!isRecord(value)) return false;

  return isNonNegativeInteger(value.estimatedPages)
    && isNonNegativeInteger(value.estimatedFollowersCredits)
    && isNonNegativeInteger(value.estimatedTotalCredits)
    && isNonNegativeInteger(value.estimatedPageSize)
    && typeof value.estimateIsCapped === "boolean"
    && isNonNegativeInteger(value.maxPages);
}

export function isProfileResponse(value: unknown): value is ProfileResponse {
  return isRecord(value)
    && isInstagramProfile(value.profile)
    && isProfileEstimate(value.estimate);
}

function removeInvalidCache(storage: ProfileCacheStorage) {
  try {
    storage.removeItem(PROFILE_CACHE_KEY);
  } catch {
    // Browser storage is a convenience; failures must not break the tool.
  }
}

export function loadLastProfile(
  storage: ProfileCacheStorage,
  now = Date.now(),
): ProfileResponse | null {
  let serialized: string | null;

  try {
    serialized = storage.getItem(PROFILE_CACHE_KEY);
  } catch {
    return null;
  }

  if (serialized === null) return null;

  try {
    const entry: unknown = JSON.parse(serialized);
    if (
      !isRecord(entry)
      || entry.version !== PROFILE_CACHE_VERSION
      || !isNonNegativeInteger(entry.savedAt)
      || now < entry.savedAt
      || now - entry.savedAt > PROFILE_CACHE_TTL_MS
      || !isProfileResponse(entry.profile)
    ) {
      removeInvalidCache(storage);
      return null;
    }

    return entry.profile;
  } catch {
    removeInvalidCache(storage);
    return null;
  }
}

export function saveLastProfile(
  profile: unknown,
  storage: ProfileCacheStorage,
  now = Date.now(),
): boolean {
  if (!isProfileResponse(profile) || !isNonNegativeInteger(now)) return false;

  const entry: ProfileCacheEntry = {
    version: PROFILE_CACHE_VERSION,
    savedAt: now,
    profile,
  };

  try {
    storage.setItem(PROFILE_CACHE_KEY, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function clearLastProfile(storage: ProfileCacheStorage) {
  removeInvalidCache(storage);
}
