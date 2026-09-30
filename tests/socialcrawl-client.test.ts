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

describe("SocialCrawl follower response diagnostics", () => {
  it.each([
    { cursorPresent: false, requestId: "body-request-id" },
    { cursorPresent: true, requestId: "body-request-id-with-cursor" },
  ])(
    "logs only safe response metadata when cursor_present=$cursorPresent",
    async ({ cursorPresent, requestId }) => {
      const diagnosticLogger = vi.fn();
      const privateCursor = "private-cursor-value";
      const privateApiKey = "private-api-key";
      const privateUsername = "private-follower-name";
      const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
        success: true,
        request_id: requestId,
        cached: true,
        credits_used: 10,
        data: { items: [{ author: { username: privateUsername } }] },
        pagination: {
          page_size: 66,
          has_more: true,
          next_cursor: privateCursor,
        },
      }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "CF-Cache-Status": "HIT",
          "Cache-Control": "public, max-age=60",
          Age: "12",
          "X-Request-Id": "header-request-id",
        },
      }));

      const result = await socialCrawlRequest(
        "/instagram/followers?handle=example.user&coverage=full",
        {
          apiKey: privateApiKey,
          maxRetries: 0,
          diagnostics: {
            jobId: "00000000-0000-4000-8000-000000000001",
            handle: "example.user",
            coverage: "full",
            cursorPresent,
          },
        },
        { fetchImpl, diagnosticLogger },
      );

      expect(result.success).toBe(true);
      expect(diagnosticLogger).toHaveBeenCalledWith(
        "SocialCrawl followers response",
        {
          job_id: "00000000-0000-4000-8000-000000000001",
          handle: "example.user",
          coverage: "full",
          cursor_present: cursorPresent,
          provider_request_id: requestId,
          http_status: 200,
          cached: true,
          cache_status: "HIT",
          cache_control: "public, max-age=60",
          age: "12",
          credits_used: 10,
          provider_items_count: 1,
          reported_page_size: 66,
          pagination_has_more: true,
          next_cursor_present: true,
        },
      );

      const serializedLog = JSON.stringify(diagnosticLogger.mock.calls);
      expect(serializedLog).not.toContain(privateApiKey);
      expect(serializedLog).not.toContain(privateCursor);
      expect(serializedLog).not.toContain(privateUsername);
    },
  );

  it("uses the documented response header when the body has no request_id", async () => {
    const diagnosticLogger = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      credits_used: 5,
      data: { items: [] },
      pagination: { page_size: 50, has_more: false },
    }), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Request-Id": "header-request-id" },
    }));

    await socialCrawlRequest("/instagram/followers?handle=example.user&coverage=full", {
      apiKey: "test-key",
      maxRetries: 0,
      diagnostics: {
        handle: "example.user",
        coverage: "full",
        cursorPresent: false,
      },
    }, { fetchImpl, diagnosticLogger });

    expect(diagnosticLogger.mock.calls[0]?.[1]).toMatchObject({
      job_id: null,
      provider_request_id: "header-request-id",
      provider_items_count: 0,
      pagination_has_more: false,
      next_cursor_present: false,
    });
  });

  it("keeps successful exports working when diagnostic logging throws", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      data: { items: [] },
      pagination: { page_size: 50, has_more: false },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    await expect(socialCrawlRequest(
      "/instagram/followers?handle=example.user&coverage=full",
      {
        apiKey: "test-key",
        maxRetries: 0,
        diagnostics: {
          handle: "example.user",
          coverage: "full",
          cursorPresent: false,
        },
      },
      {
        fetchImpl,
        diagnosticLogger: () => {
          throw new Error("logger unavailable");
        },
      },
    )).resolves.toMatchObject({ success: true });
  });
});
