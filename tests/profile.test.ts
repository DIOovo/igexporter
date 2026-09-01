import { beforeEach, describe, expect, it, vi } from "vitest";

import { socialCrawlRequest } from "@/lib/socialcrawl/client";
import { fetchInstagramProfile } from "@/lib/instagram/profile";

vi.mock("@/lib/socialcrawl/client", () => ({
  socialCrawlRequest: vi.fn(),
}));

describe("fetchInstagramProfile", () => {
  beforeEach(() => {
    vi.mocked(socialCrawlRequest).mockReset();
  });

  it("maps the verified data.author profile fields and 50-item estimate", async () => {
    vi.mocked(socialCrawlRequest).mockResolvedValue({
      success: true,
      data: {
        author: {
          username: "instagram",
          display_name: "Instagram",
          avatar_url: "https://example.com/avatar.jpg",
          bio: "Profile bio",
          followers: 101,
          following: 10,
          posts_count: 20,
          verified: true,
          private: true,
          url: "https://example.com/external-bio-link",
        },
        computed: {},
      },
      credits_used: 1,
      credits_remaining: 99,
    });

    const result = await fetchInstagramProfile("instagram", "test-key", 10);

    expect(result.profile).toEqual({
      handle: "instagram",
      username: "instagram",
      displayName: "Instagram",
      avatarUrl: "https://example.com/avatar.jpg",
      bio: "Profile bio",
      followersCount: 101,
      followingCount: 10,
      postsCount: 20,
      verified: true,
      isPrivate: true,
      profileUrl: "https://www.instagram.com/instagram/",
    });
    expect(result.estimate).toEqual({
      estimatedPages: 3,
      estimatedFollowersCredits: 15,
      estimatedTotalCredits: 16,
      estimatedPageSize: 50,
      estimateIsCapped: false,
      maxPages: 10,
    });
  });
});
