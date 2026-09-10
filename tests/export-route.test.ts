import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/instagram/export/route";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { getServerConfig, getTurnstileSecretKey } from "@/lib/config";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { AppError } from "@/lib/socialcrawl/errors";

vi.mock("@/lib/config", () => ({
  ESTIMATED_FOLLOWERS_PAGE_SIZE: 50,
  getServerConfig: vi.fn(),
  getTurnstileSecretKey: vi.fn(),
}));

vi.mock("@/lib/instagram/followers", () => ({
  fetchInstagramFollowers: vi.fn(),
}));

vi.mock("@/lib/security/turnstile", () => ({
  TURNSTILE_EXPORT_ACTION: "instagram_export",
  verifyTurnstileToken: vi.fn(),
}));

const billingStore = {
  ensureBillingSubject: vi.fn(),
  reserveRows: vi.fn(),
  settleRows: vi.fn(),
  releaseRows: vi.fn(),
};

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...original, getBillingStore: vi.fn(() => billingStore) };
});

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn().mockResolvedValue({
    cookieSubjectId: "e02b3e12-9062-48d9-b769-2cffb176dd8a",
    subjectId: "e02b3e12-9062-48d9-b769-2cffb176dd8a",
    shouldSetCookie: false,
  }),
  billingCookieHeader: vi.fn(),
}));

function exportRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/instagram/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/instagram/export protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTurnstileSecretKey).mockReturnValue("test-secret");
    vi.mocked(getServerConfig).mockReturnValue({ apiKey: "test-api-key", maxPages: 1 });
    vi.mocked(verifyTurnstileToken).mockResolvedValue(undefined);
    billingStore.reserveRows.mockResolvedValue({
      usageId: "usage-1",
      reservedRows: 50,
      remainingRows: 450,
    });
    vi.mocked(fetchInstagramFollowers).mockResolvedValue({
      followers: [{ username: "one", profileUrl: "https://www.instagram.com/one/" }],
      pagesFetched: 1,
      creditsUsed: 5,
      pageSizes: [50],
      partial: true,
      stopReason: "max_pages",
    });
  });

  it("rejects a missing token before any SocialCrawl followers call", async () => {
    vi.mocked(verifyTurnstileToken).mockRejectedValue(
      new AppError("BOT_VERIFICATION_REQUIRED", 400),
    );

    const response = await POST(exportRequest({ handle: "instagram" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "BOT_VERIFICATION_REQUIRED" },
    });
    expect(verifyTurnstileToken).toHaveBeenCalledWith(undefined, "test-secret", {
      expectedAction: "instagram_export",
    });
    expect(getServerConfig).not.toHaveBeenCalled();
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });

  it("does not call SocialCrawl when Turnstile verification fails", async () => {
    vi.mocked(verifyTurnstileToken).mockRejectedValue(
      new AppError("BOT_VERIFICATION_FAILED", 403),
    );

    const response = await POST(exportRequest({
      handle: "instagram",
      turnstileToken: "invalid-token",
    }));

    expect(response.status).toBe(403);
    expect(getServerConfig).not.toHaveBeenCalled();
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });

  it("returns a configuration error when the selected Turnstile Secret is missing", async () => {
    vi.mocked(getTurnstileSecretKey).mockImplementation(() => {
      throw new AppError("CONFIGURATION_ERROR", 503);
    });

    const response = await POST(exportRequest({
      handle: "instagram",
      turnstileToken: "valid-token",
    }));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: "CONFIGURATION_ERROR" },
    });
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
    expect(getServerConfig).not.toHaveBeenCalled();
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });

  it("logs safe diagnostic metadata without changing a billing configuration response", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(getBillingStore).mockImplementationOnce(() => {
      throw new BillingConfigurationError();
    });

    const response = await POST(exportRequest({
      handle: "instagram",
      turnstileToken: "valid-token",
    }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "CONFIGURATION_ERROR",
        message: "The server is not fully configured yet.",
      },
    });
    expect(consoleError).toHaveBeenCalledWith("export:error-stage", {
      stage: "server-config:passed",
      errorName: "BillingConfigurationError",
      errorMessage: "Durable billing storage is not configured.",
      isBillingConfigurationError: true,
      isAppError: false,
      errorStackFirstFiveLines: expect.stringContaining("BillingConfigurationError"),
    });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("test-api-key");
  });

  it("verifies Turnstile before reading SocialCrawl config and exporting", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await POST(exportRequest({
      handle: "@instagram",
      turnstileToken: "valid-token",
    }));

    expect(response.status).toBe(200);
    expect(verifyTurnstileToken).toHaveBeenCalledWith("valid-token", "test-secret", {
      expectedAction: "instagram_export",
    });
    expect(fetchInstagramFollowers).toHaveBeenCalledWith("instagram", 1, {
      apiKey: "test-api-key",
      maxRows: 50,
    });
    expect(vi.mocked(verifyTurnstileToken).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(getServerConfig).mock.invocationCallOrder[0]);
    expect(vi.mocked(getServerConfig).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(fetchInstagramFollowers).mock.invocationCallOrder[0]);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-export-credits")).toBe("5");
    expect(consoleLog.mock.calls.map(([message]) => message)).toEqual([
      "export:start",
      "turnstile:passed",
      "server-config:passed",
      "billing-store:created",
      "reserveRows:passed",
      "followers-fetch:start",
    ]);
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("test-api-key");
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("valid-token");
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("instagram");
  });
});
