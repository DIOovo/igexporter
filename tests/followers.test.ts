import { describe, expect, it, vi } from "vitest";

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

describe("fetchInstagramFollowers", () => {
  it("uses no cursor on the first request and the returned cursor on the next request", async () => {
    const paths: string[] = [];
    const responses = [
      page([{ author: { username: "one", display_name: "One" } }], { has_more: true, next_cursor: "opaque+cursor=", page_size: 50 }),
      page([{ author: { username: "two", avatar_url: "https://example.com/two.jpg" } }], { has_more: false, page_size: 1 }, 0),
    ];
    const fetchPage = vi.fn(async (path: string) => {
      paths.push(path);
      return responses.shift()!;
    });

    const result = await fetchInstagramFollowers("instagram", 10, { fetchPage, now: () => 0, deadline: 10_000 });

    expect(paths[0]).toBe("/instagram/followers?handle=instagram&coverage=full");
    expect(paths[1]).toContain("cursor=opaque%2Bcursor%3D");
    expect(result.pagesFetched).toBe(2);
    expect(result.creditsUsed).toBe(5);
    expect(result.pageSizes).toEqual([50, 1]);
    expect(result.partial).toBe(false);
    expect(result.followers.map((follower) => follower.username)).toEqual(["one", "two"]);
  });

  it("stops at maxPages without sending an extra request", async () => {
    const fetchPage = vi.fn(async () => page(
      [{ author: { username: "one" } }],
      { has_more: true, next_cursor: "next", page_size: 50 },
    ));

    const result = await fetchInstagramFollowers("instagram", 1, { fetchPage, now: () => 0, deadline: 10_000 });

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(result.partial).toBe(true);
    expect(result.stopReason).toBe("max_pages");
  });

  it("stops on the real returned row count without assuming a fixed page size", async () => {
    const responses = [
      page(
        Array.from({ length: 30 }, (_, index) => ({ author: { username: `one_${index}` } })),
        { has_more: true, next_cursor: "next-1", page_size: 30 },
      ),
      page(
        Array.from({ length: 30 }, (_, index) => ({ author: { username: `two_${index}` } })),
        { has_more: true, next_cursor: "next-2", page_size: 30 },
      ),
    ];
    const fetchPage = vi.fn(async () => responses.shift()!);

    const result = await fetchInstagramFollowers("instagram", 10, {
      fetchPage,
      maxRows: 50,
      now: () => 0,
      deadline: 10_000,
    });

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(result.followers).toHaveLength(60);
    expect(result.pageSizes).toEqual([30, 30]);
    expect(result.partial).toBe(true);
    expect(result.stopReason).toBe("allowance_limit");
  });

  it("fails safely when has_more is true without next_cursor", async () => {
    const fetchPage = vi.fn(async () => page(
      [{ author: { username: "one" } }],
      { has_more: true, page_size: 50 },
    ));

    await expect(fetchInstagramFollowers("instagram", 3, { fetchPage, now: () => 0, deadline: 10_000 }))
      .rejects.toMatchObject({ code: "UPSTREAM_INVALID_RESPONSE" } satisfies Partial<AppError>);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("stops immediately when has_more is false", async () => {
    const fetchPage = vi.fn(async () => page([], { has_more: false, page_size: 50 }, 0));

    const result = await fetchInstagramFollowers("instagram", 10, { fetchPage, now: () => 0, deadline: 10_000 });

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(result.stopReason).toBe("complete");
  });

  it("maps the verified data.items[].author follower fields", async () => {
    const fetchPage = vi.fn(async () => page([
      {
        author: {
          username: "verified_user",
          display_name: "Verified User",
          followers: 123,
          url: "https://example.com/external-bio-link",
          avatar_url: "https://example.com/avatar.jpg",
          verified: true,
        },
      },
    ], { has_more: false, page_size: 50 }));

    const result = await fetchInstagramFollowers("instagram", 1, { fetchPage, now: () => 0, deadline: 10_000 });

    expect(result.followers[0]).toEqual({
      username: "verified_user",
      fullName: "Verified User",
      followersCount: 123,
      profileUrl: "https://www.instagram.com/verified_user/",
      avatarUrl: "https://example.com/avatar.jpg",
      verified: true,
    });
  });
});
