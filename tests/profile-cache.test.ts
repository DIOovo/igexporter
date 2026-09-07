import { describe, expect, it } from "vitest";

import {
  PROFILE_CACHE_KEY,
  PROFILE_CACHE_TTL_MS,
  PROFILE_CACHE_VERSION,
  loadLastProfile,
  saveLastProfile,
} from "@/lib/client/profile-cache";
import type { ProfileResponse } from "@/types/instagram";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const profileResponse: ProfileResponse = {
  profile: {
    handle: "red.bell3",
    username: "red.bell3",
    displayName: "AHRI",
    avatarUrl: "https://example.com/avatar.jpg",
    bio: "Public profile",
    followersCount: 125_612,
    followingCount: 321,
    postsCount: 42,
    verified: false,
    isPrivate: false,
    profileUrl: "https://www.instagram.com/red.bell3/",
  },
  estimate: {
    estimatedPages: 10,
    estimatedFollowersCredits: 50,
    estimatedTotalCredits: 51,
    estimatedPageSize: 50,
    estimateIsCapped: true,
    maxPages: 10,
  },
};

describe("last successful profile cache", () => {
  it("saves a successful profile with version and timestamp", () => {
    const storage = new MemoryStorage();

    expect(saveLastProfile(profileResponse, storage, 1_000)).toBe(true);
    expect(JSON.parse(storage.getItem(PROFILE_CACHE_KEY) ?? "null")).toEqual({
      version: PROFILE_CACHE_VERSION,
      savedAt: 1_000,
      profile: profileResponse,
    });
  });

  it("restores a valid cached profile and its username input value", () => {
    const storage = new MemoryStorage();
    saveLastProfile(profileResponse, storage, 1_000);

    const restored = loadLastProfile(storage, 2_000);

    expect(restored).toEqual(profileResponse);
    expect(restored?.profile.handle).toBe("red.bell3");
  });

  it("ignores and removes an expired profile", () => {
    const storage = new MemoryStorage();
    saveLastProfile(profileResponse, storage, 1_000);

    expect(loadLastProfile(storage, 1_000 + PROFILE_CACHE_TTL_MS + 1)).toBeNull();
    expect(storage.getItem(PROFILE_CACHE_KEY)).toBeNull();
  });

  it("ignores and removes malformed JSON", () => {
    const storage = new MemoryStorage();
    storage.setItem(PROFILE_CACHE_KEY, "{not-json");

    expect(loadLastProfile(storage, 2_000)).toBeNull();
    expect(storage.getItem(PROFILE_CACHE_KEY)).toBeNull();
  });

  it("ignores and removes the wrong cache version", () => {
    const storage = new MemoryStorage();
    storage.setItem(PROFILE_CACHE_KEY, JSON.stringify({
      version: PROFILE_CACHE_VERSION + 1,
      savedAt: 1_000,
      profile: profileResponse,
    }));

    expect(loadLastProfile(storage, 2_000)).toBeNull();
    expect(storage.getItem(PROFILE_CACHE_KEY)).toBeNull();
  });

  it("does not overwrite a previous success with an invalid response", () => {
    const storage = new MemoryStorage();
    saveLastProfile(profileResponse, storage, 1_000);
    const previous = storage.getItem(PROFILE_CACHE_KEY);

    expect(saveLastProfile({ error: "ACCOUNT_NOT_FOUND" }, storage, 2_000)).toBe(false);
    expect(storage.getItem(PROFILE_CACHE_KEY)).toBe(previous);
  });

  it("rejects a malformed profile object", () => {
    const storage = new MemoryStorage();
    storage.setItem(PROFILE_CACHE_KEY, JSON.stringify({
      version: PROFILE_CACHE_VERSION,
      savedAt: 1_000,
      profile: { ...profileResponse, profile: { username: "missing-fields" } },
    }));

    expect(loadLastProfile(storage, 2_000)).toBeNull();
    expect(storage.getItem(PROFILE_CACHE_KEY)).toBeNull();
  });

  it("stores only display profile data, not Turnstile or export state", () => {
    const storage = new MemoryStorage();
    saveLastProfile(profileResponse, storage, 1_000);

    const serialized = storage.getItem(PROFILE_CACHE_KEY) ?? "";
    expect(serialized).not.toContain("turnstileToken");
    expect(serialized).not.toContain("downloadUrl");
    expect(serialized).not.toContain("exportResult");
    expect(serialized).not.toContain("next_cursor");
  });

  it("replaces the previous profile after a new successful lookup", () => {
    const storage = new MemoryStorage();
    saveLastProfile(profileResponse, storage, 1_000);
    saveLastProfile({
      ...profileResponse,
      profile: {
        ...profileResponse.profile,
        handle: "nasa",
        username: "nasa",
      },
    }, storage, 2_000);

    expect(loadLastProfile(storage, 3_000)?.profile.handle).toBe("nasa");
  });
});
