import { describe, expect, it, vi } from "vitest";

import { TURNSTILE_EXPORT_ACTION, verifyTurnstileToken } from "@/lib/security/turnstile";
import type { AppError } from "@/lib/socialcrawl/errors";

describe("verifyTurnstileToken", () => {
  it("rejects a missing token without calling Cloudflare", async () => {
    const fetchImpl = vi.fn();

    await expect(verifyTurnstileToken(undefined, "test-secret", {}, { fetchImpl }))
      .rejects.toMatchObject({ code: "BOT_VERIFICATION_REQUIRED" } satisfies Partial<AppError>);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects an invalid oversized token without calling Cloudflare", async () => {
    const fetchImpl = vi.fn();

    await expect(verifyTurnstileToken("x".repeat(2_049), "test-secret", {}, { fetchImpl }))
      .rejects.toMatchObject({ code: "BOT_VERIFICATION_FAILED" } satisfies Partial<AppError>);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fails closed when Cloudflare rejects verification", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      success: false,
      "error-codes": ["invalid-input-response"],
      action: TURNSTILE_EXPORT_ACTION,
      hostname: "example.com",
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(verifyTurnstileToken("test-token", "test-secret", {}, { fetchImpl }))
      .rejects.toMatchObject({ code: "BOT_VERIFICATION_FAILED", status: 403 } satisfies Partial<AppError>);
    expect(consoleError).toHaveBeenCalledWith("Turnstile siteverify rejected verification", {
      success: false,
      "error-codes": ["invalid-input-response"],
      action: TURNSTILE_EXPORT_ACTION,
      hostname: "example.com",
    });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("test-token");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("test-secret");
    consoleError.mockRestore();
  });

  it("accepts a successful response with the expected action", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      success: true,
      action: TURNSTILE_EXPORT_ACTION,
      hostname: "example.com",
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(verifyTurnstileToken("test-token", "test-secret", {
      expectedAction: TURNSTILE_EXPORT_ACTION,
    }, { fetchImpl })).resolves.toBeUndefined();

    const request = fetchImpl.mock.calls[0]?.[1];
    expect(request?.method).toBe("POST");
    expect(String(request?.body)).toContain("response=test-token");
  });

  it("rejects a successful response with the wrong action", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      success: true,
      action: "different_action",
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(verifyTurnstileToken("test-token", "test-secret", {
      expectedAction: TURNSTILE_EXPORT_ACTION,
    }, { fetchImpl })).rejects.toMatchObject({
      code: "BOT_VERIFICATION_FAILED",
      status: 403,
    } satisfies Partial<AppError>);
  });

  it("fails closed when Cloudflare verification times out", async () => {
    const fetchImpl = vi.fn((_url: URL | RequestInfo, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted", "AbortError"));
      });
    }));

    await expect(verifyTurnstileToken("test-token", "test-secret", {}, {
      fetchImpl,
      timeoutMs: 1,
    })).rejects.toMatchObject({ code: "BOT_VERIFICATION_FAILED", status: 503 } satisfies Partial<AppError>);
  });
});
