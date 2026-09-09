import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/instagram/export/route";
import { getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { getServerConfig, getTurnstileSecretKey } from "@/lib/config";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { AppError } from "@/lib/socialcrawl/errors";

vi.mock("@/lib/billing/identity", () => ({
  billingCookieHeader: vi.fn(),
  getOrCreateBillingIdentity: vi.fn(),
}));

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...actual, getBillingStore: vi.fn() };
});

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

const subjectId = "11111111-1111-4111-8111-111111111111";

function request(): Request {
  return new Request("http://localhost/api/instagram/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handle: "instagram", turnstileToken: "valid-token" }),
  });
}

describe("POST /api/instagram/export allowance enforcement", () => {
  const reserveRows = vi.fn();
  const settleRows = vi.fn();
  const releaseRows = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTurnstileSecretKey).mockReturnValue("test-secret");
    vi.mocked(getServerConfig).mockReturnValue({ apiKey: "test-api-key", maxPages: 10 });
    vi.mocked(verifyTurnstileToken).mockResolvedValue(undefined);
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      cookieSubjectId: subjectId,
      subjectId,
      shouldSetCookie: false,
    });
    vi.mocked(getBillingStore).mockReturnValue({
      reserveRows,
      settleRows,
      releaseRows,
    } as unknown as ReturnType<typeof getBillingStore>);
    reserveRows.mockResolvedValue({
      usageId: "usage-1",
      reservedRows: 500,
      remainingRows: 0,
    });
    settleRows.mockResolvedValue(undefined);
    releaseRows.mockResolvedValue(undefined);
    vi.mocked(fetchInstagramFollowers).mockResolvedValue({
      followers: Array.from({ length: 50 }, (_, index) => ({
        username: `follower_${index}`,
      })),
      pagesFetched: 1,
      creditsUsed: 5,
      pageSizes: [50],
      partial: true,
      stopReason: "max_pages",
    });
  });

  it("rejects an exhausted subject before any paid SocialCrawl request", async () => {
    reserveRows.mockResolvedValue({
      usageId: "usage-empty",
      reservedRows: 0,
      remainingRows: 0,
    });

    const response = await POST(request());

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({
      error: { code: "ALLOWANCE_EXHAUSTED" },
    });
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
    expect(settleRows).not.toHaveBeenCalled();
  });

  it("caps CSV rows to the atomic reservation and settles only rows delivered", async () => {
    reserveRows.mockResolvedValue({
      usageId: "usage-25",
      reservedRows: 25,
      remainingRows: 0,
    });

    const response = await POST(request());
    const csv = await response.text();

    expect(response.status).toBe(200);
    expect(reserveRows).toHaveBeenCalledWith(subjectId, 500);
    expect(fetchInstagramFollowers).toHaveBeenCalledWith("instagram", 10, {
      apiKey: "test-api-key",
      maxRows: 25,
    });
    expect(settleRows).toHaveBeenCalledTimes(1);
    expect(settleRows).toHaveBeenCalledWith("usage-25", 25);
    expect(releaseRows).not.toHaveBeenCalled();
    expect(response.headers.get("x-export-followers")).toBe("25");
    expect(response.headers.get("x-export-partial")).toBe("true");
    expect(response.headers.get("x-export-stop-reason")).toBe("allowance_limit");
    expect(csv).toContain("follower_24");
    expect(csv).not.toContain("follower_25");
  });

  it("reserves rows only from the canonical subject for an alias cookie", async () => {
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValueOnce({
      cookieSubjectId: "22222222-2222-4222-8222-222222222222",
      subjectId,
      shouldSetCookie: true,
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(reserveRows).toHaveBeenCalledWith(subjectId, 500);
    expect(reserveRows).not.toHaveBeenCalledWith(
      "22222222-2222-4222-8222-222222222222",
      expect.any(Number),
    );
  });

  it("settles a naturally partial export by the actual returned row count", async () => {
    reserveRows.mockResolvedValue({
      usageId: "usage-500",
      reservedRows: 500,
      remainingRows: 2_500,
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(settleRows).toHaveBeenCalledWith("usage-500", 50);
    expect(response.headers.get("x-export-rows-remaining")).toBe("2950");
  });

  it("releases the reservation when SocialCrawl fails", async () => {
    vi.mocked(fetchInstagramFollowers).mockRejectedValue(
      new AppError("UPSTREAM_UNAVAILABLE", 503),
    );

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(settleRows).not.toHaveBeenCalled();
    expect(releaseRows).toHaveBeenCalledTimes(1);
    expect(releaseRows).toHaveBeenCalledWith("usage-1");
  });
});
