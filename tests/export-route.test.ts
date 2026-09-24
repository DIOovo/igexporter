import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as legacyPost } from "@/app/api/instagram/export/route";
import { POST as createJobPost } from "@/app/api/instagram/export-jobs/route";
import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getExportIpHmacSecret, getTurnstileSecretKey } from "@/lib/config";
import { DailyExportLimitReachedError } from "@/lib/export-jobs/store";
import type { InternalExportJob } from "@/lib/export-jobs/types";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { verifyTurnstileToken } from "@/lib/security/turnstile";

const SUBJECT_ID = "00000000-0000-4000-8000-0000000000a1";

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return {
    ...original,
    getBillingStore: vi.fn(() => ({ ensureBillingSubject: vi.fn() })),
  };
});

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn(),
  billingCookieHeader: vi.fn(),
}));

const exportJobStore = { createJob: vi.fn() };

vi.mock("@/lib/export-jobs/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/export-jobs/store")>();
  return {
    ...original,
    getExportJobStore: vi.fn(() => exportJobStore),
  };
});

vi.mock("@/lib/security/turnstile", () => ({
  TURNSTILE_EXPORT_ACTION: "instagram_export",
  verifyTurnstileToken: vi.fn(),
}));

vi.mock("@/lib/config", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/config")>();
  return {
    ...original,
    getExportIpHmacSecret: vi.fn(),
    getTurnstileSecretKey: vi.fn(),
  };
});

vi.mock("@/lib/instagram/followers", () => ({
  fetchInstagramFollowers: vi.fn(),
}));

const readyJob: InternalExportJob = {
  id: "00000000-0000-4000-8000-0000000000e1",
  billingSubjectId: SUBJECT_ID,
  usageId: "00000000-0000-4000-8000-0000000000f1",
  instagramHandle: "example.user",
  status: "ready",
  reservedRows: 3_000,
  uniqueRows: 0,
  providerRowsReceived: 0,
  duplicateRowsDropped: 0,
  quotaRowsSkipped: 0,
  pagesFetched: 0,
  creditsUsed: 0,
  nextCursor: null,
  hasMore: true,
  maxTotalPages: 200,
  stopReason: null,
  errorCode: null,
  leaseToken: null,
  leaseExpiresAt: null,
  activeExpiresAt: "2026-09-24T01:00:00.000Z",
  downloadExpiresAt: null,
  createdAt: "2026-09-24T00:00:00.000Z",
  updatedAt: "2026-09-24T00:00:00.000Z",
  completedAt: null,
};

function request(): Request {
  return new Request("http://localhost/api/instagram/export", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-vercel-forwarded-for": "203.0.113.42",
    },
    body: JSON.stringify({ handle: "example.user", turnstileToken: "valid-token" }),
  });
}

describe("POST /api/instagram/export compatibility alias", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTurnstileSecretKey).mockReturnValue("test-secret");
    vi.mocked(getExportIpHmacSecret).mockReturnValue("daily-export-test-secret");
    vi.mocked(verifyTurnstileToken).mockResolvedValue(undefined);
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      cookieSubjectId: SUBJECT_ID,
      subjectId: SUBJECT_ID,
      shouldSetCookie: false,
    });
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    exportJobStore.createJob.mockResolvedValue(readyJob);
  });

  it("uses the exact canonical export-job creation handler", () => {
    expect(legacyPost).toBe(createJobPost);
  });

  it("cannot bypass the shared Free daily limit", async () => {
    exportJobStore.createJob.mockRejectedValue(new DailyExportLimitReachedError());

    const response = await legacyPost(request());

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      error: { code: "DAILY_EXPORT_LIMIT_REACHED" },
    });
    expect(exportJobStore.createJob).toHaveBeenCalledTimes(1);
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });

  it("creates a resumable job when the shared store accepts a Paid subject", async () => {
    const response = await legacyPost(request());

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id: readyJob.id,
      status: "ready",
      reservedRows: 3_000,
    });
    expect(exportJobStore.createJob).toHaveBeenCalledWith({
      billingSubjectId: SUBJECT_ID,
      ipHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      instagramHandle: "example.user",
      requestedRows: 10_000,
      maxTotalPages: 200,
    });
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });
});
