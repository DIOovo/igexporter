import { describe, expect, it, vi } from "vitest";

import { socialCrawlRequest } from "@/lib/socialcrawl/client";

describe("socialCrawlRequest retry behavior", () => {
  it("honors a numeric Retry-After before retrying a 429", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), {
        status: 429,
        headers: { "Retry-After": "2", "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    const sleep = vi.fn(async () => undefined);

    const result = await socialCrawlRequest("/instagram/profile?handle=test", {
      apiKey: "test-key",
      maxRetries: 1,
    }, { fetchImpl, sleep, now: () => 0, random: () => 0 });

    expect(result.success).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(2_000);
  });

  it("retries 503 only up to the configured limit", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: false }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    }));
    const sleep = vi.fn(async () => undefined);

    await expect(socialCrawlRequest("/instagram/profile?handle=test", {
      apiKey: "test-key",
      maxRetries: 2,
    }, { fetchImpl, sleep, now: () => 0, random: () => 0 }))
      .rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });
});
