import { describe, expect, it, vi } from "vitest";

import { fetchInstagramFollowerPage } from "@/lib/instagram/follower-page";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { AppError } from "@/lib/socialcrawl/errors";
import type { SocialCrawlEnvelope } from "@/types/socialcrawl";

function page(
  items: unknown[],
  pagination: { has_more: boolean; next_cursor?: string; page_size: number },
  creditsUsed = 5,
): SocialCrawlEnvelope {
  return {
    success: true,
    data: { items },
    credits_used: creditsUsed,
    pagination,
  };
}

describe("fetchInstagramFollowerPage", () => {
  it("preserves string IDs, strict privacy flags and explicit truncation", async () => {
    const result = await fetchInstagramFollowerPage({
      handle: "demo",
      deadline: 1,
      fetchPage: vi.fn().mockResolvedValue({
        ...page([], { has_more: false, page_size: 50 }),
        data: { truncated: true, items: [
          { author: { username: "first", id: "90071992547409931", private: false } },
          { author: { username: "second", id: "second-id", private: true } },
          { author: { username: "third", private: "false" } },
        ] },
      }),
    });
    expect(result.truncated).toBe(true);
    expect(result.followers[0]).toMatchObject({ instagramUserId: "90071992547409931", isPrivate: false });
    expect(result.followers[1]).toMatchObject({ instagramUserId: "second-id", isPrivate: true });
    expect(result.followers[2]).not.toHaveProperty("isPrivate");
  });

  it("exposes optional dropped and total counters per page", async () => {
    const envelope = page([], { has_more: false, page_size: 50 });
    const fetchPage = vi.fn().mockResolvedValueOnce({
      ...envelope, data: { items: [], dropped: 0, total: 2 },
    }).mockResolvedValueOnce({
      ...envelope, data: { items: [], dropped: "invalid", total: -1 },
    });
    const options = { handle: "demo", deadline: 1, fetchPage };
    expect(await fetchInstagramFollowerPage(options)).toMatchObject({ dropped: 0, total: 2 });
    expect(await fetchInstagramFollowerPage(options)).not.toHaveProperty("dropped");
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("sends no cursor on the first page", async () => {
    const fetchPage = vi.fn(async (path: string) => {
      expect(path).toBe("/instagram/followers?handle=instagram&coverage=full");
      return page([{ author: { username: "one" } }], { has_more: false, page_size: 50 });
    });

    const result = await fetchInstagramFollowerPage({
      handle: "instagram",
      apiKey: "key",
      deadline: 10_000,
      fetchPage,
    });

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(result.followers.map((follower) => follower.username)).toEqual(["one"]);
    expect(result.hasMore).toBe(false);
  });

  it("sends the supplied cursor exactly on the next page", async () => {
    const cursor = "opaque+cursor=";
    const fetchPage = vi.fn(async (path: string) => {
      expect(path).toContain("coverage=full");
      expect(path).toContain("cursor=opaque%2Bcursor%3D");
      return page([{ author: { username: "two" } }], { has_more: false, page_size: 50 }, 0);
    });

    await fetchInstagramFollowerPage({
      handle: "instagram",
      cursor,
      apiKey: "key",
      deadline: 10_000,
      fetchPage,
    });

    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("returns hasMore=false with no next cursor when the page is complete", async () => {
    const fetchPage = vi.fn(async () => page([], { has_more: false, page_size: 50 }, 0));

    const result = await fetchInstagramFollowerPage({
      handle: "x",
      apiKey: "key",
      deadline: 1_000,
      fetchPage,
    });

    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeUndefined();
  });

  it("returns the next cursor when hasMore is true", async () => {
    const fetchPage = vi.fn(async () => page(
      [],
      { has_more: true, next_cursor: "next-cursor", page_size: 50 },
    ));

    const result = await fetchInstagramFollowerPage({
      handle: "x",
      apiKey: "key",
      deadline: 1_000,
      fetchPage,
    });

    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("next-cursor");
  });

  it("fails safely when hasMore is true but the cursor is missing", async () => {
    const fetchPage = vi.fn(async () => page([], { has_more: true, page_size: 50 }));

    await expect(fetchInstagramFollowerPage({
      handle: "x",
      apiKey: "key",
      deadline: 1_000,
      fetchPage,
    })).rejects.toMatchObject({ code: "UPSTREAM_INVALID_RESPONSE" } satisfies Partial<AppError>);
  });

  it("keeps the follower field mapping unchanged", async () => {
    const fetchPage = vi.fn(async () => page([
      {
        author: {
          id: "998877",
          username: "verified_user",
          display_name: "Verified User",
          followers: 123,
          avatar_url: "https://example.com/avatar.jpg",
          verified: true,
        },
      },
    ], { has_more: false, page_size: 50 }));

    const result = await fetchInstagramFollowerPage({
      handle: "x",
      apiKey: "key",
      deadline: 1_000,
      fetchPage,
    });

    expect(result.followers[0]).toEqual({
      instagramUserId: "998877",
      username: "verified_user",
      fullName: "Verified User",
      followersCount: 123,
      profileUrl: "https://www.instagram.com/verified_user/",
      avatarUrl: "https://example.com/avatar.jpg",
      verified: true,
    });
  });

  it("reports credits used and page size from the envelope", async () => {
    const fetchPage = vi.fn(async () => page(
      [{ author: { username: "a" } }],
      { has_more: false, page_size: 50 },
      7,
    ));

    const result = await fetchInstagramFollowerPage({
      handle: "x",
      apiKey: "key",
      deadline: 1_000,
      fetchPage,
    });

    expect(result.creditsUsed).toBe(7);
    expect(result.pageSize).toBe(50);
  });

  it("makes no real network request when the fetch dependency is injected", async () => {
    const fetchSpy = vi.fn();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    try {
      const fetchPage = vi.fn(async () => page([], { has_more: false, page_size: 50 }, 0));
      await fetchInstagramFollowerPage({
        handle: "x",
        apiKey: "key",
        deadline: 1_000,
        fetchPage,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("legacy multi-page flow", () => {
  it("still works after delegating to the single-page primitive", async () => {
    const responses = [
      page([{ author: { username: "one" } }], { has_more: true, next_cursor: "c1", page_size: 50 }, 5),
      page([{ author: { username: "two" } }], { has_more: false, page_size: 50 }, 0),
    ];
    const fetchPage = vi.fn(async () => responses.shift()!);

    const result = await fetchInstagramFollowers("instagram", 10, {
      fetchPage,
      now: () => 0,
      deadline: 10_000,
    });

    expect(result.pagesFetched).toBe(2);
    expect(result.followers.map((follower) => follower.username)).toEqual(["one", "two"]);
    expect(result.stopReason).toBe("complete");
  });
});
