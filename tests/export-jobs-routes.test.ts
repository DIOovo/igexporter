import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getJob, DELETE as deleteJob } from "@/app/api/instagram/export-jobs/[jobId]/route";
import { POST as continueJob } from "@/app/api/instagram/export-jobs/[jobId]/continue/route";
import { GET as downloadJob } from "@/app/api/instagram/export-jobs/[jobId]/download/route";
import { POST as postJobs, GET as getJobs } from "@/app/api/instagram/export-jobs/route";
import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getExportIpHmacSecret, getTurnstileSecretKey } from "@/lib/config";
import {
  ActiveExportJobExistsError,
  DailyExportLimitReachedError,
} from "@/lib/export-jobs/store";
import type { InternalExportJob } from "@/lib/export-jobs/types";
import { fetchInstagramFollowerPage } from "@/lib/instagram/follower-page";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { reportAction } from "@/lib/pvuv/server";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { AppError } from "@/lib/socialcrawl/errors";

const SUBJECT_A = "00000000-0000-4000-8000-0000000000a1";
const SUBJECT_B = "00000000-0000-4000-8000-0000000000b2";
const claimSecondExportTrial = vi.fn();

vi.mock("@/lib/pvuv/server", () => ({
  reportAction: vi.fn(),
  reportExportJob: vi.fn(),
}));

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return {
    ...original,
    getBillingStore: vi.fn(() => ({
      ensureBillingSubject: vi.fn(),
      resolveCanonicalSubject: vi.fn(),
      claimSecondExportTrial,
    })),
  };
});

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn(),
  billingCookieHeader: vi.fn(),
}));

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

vi.mock("@/lib/instagram/follower-page", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/instagram/follower-page")>();
  return {
    ...original,
    fetchInstagramFollowerPage: vi.fn(),
  };
});

const exportJobStore = {
  createJob: vi.fn(),
  getJob: vi.fn(),
  getOwnedJob: vi.fn(),
  listJobs: vi.fn(),
  cancel: vi.fn(),
  claimBatch: vi.fn(),
  appendPage: vi.fn(),
  releaseBatchLease: vi.fn(),
  finalize: vi.fn(),
  getRows: vi.fn(),
  expire: vi.fn(),
};

const internalJob: InternalExportJob = {
  id: "00000000-0000-4000-8000-0000000000e1",
  billingSubjectId: SUBJECT_A,
  usageId: "00000000-0000-4000-8000-0000000000u1",
  instagramHandle: "example.user",
  status: "ready",
  reservedRows: 10_000,
  uniqueRows: 0,
  providerRowsReceived: 0,
  duplicateRowsDropped: 0,
  quotaRowsSkipped: 0,
  pagesFetched: 0,
  creditsUsed: 0,
  nextCursor: "server-only-cursor",
  hasMore: true,
  maxTotalPages: 200,
  stopReason: null,
  errorCode: null,
  leaseToken: "server-only-lease",
  leaseExpiresAt: "2026-09-11T00:01:15.000Z",
  activeExpiresAt: "2026-09-11T01:00:00.000Z",
  downloadExpiresAt: null,
  createdAt: "2026-09-11T00:00:00.000Z",
  updatedAt: "2026-09-11T00:00:00.000Z",
  completedAt: null,
};

function identityFor(subjectId: string) {
  return { cookieSubjectId: subjectId, subjectId, shouldSetCookie: false };
}

function jsonRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/instagram/export-jobs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-vercel-forwarded-for": "203.0.113.42",
    },
    body: JSON.stringify(body),
  });
}

function jobRequest(method = "GET"): Request {
  return new Request(`http://localhost/api/instagram/export-jobs/${internalJob.id}`, { method });
}

describe("POST /api/instagram/export-jobs", () => {
  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SECOND_EXPORT_TRIAL_ENABLED", "");
    vi.mocked(getExportIpHmacSecret).mockReturnValue("daily-export-test-secret");
    vi.mocked(getTurnstileSecretKey).mockReturnValue("test-secret");
    vi.mocked(verifyTurnstileToken).mockResolvedValue(undefined);
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue(identityFor(SUBJECT_A));
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    exportJobStore.createJob.mockResolvedValue(internalJob);
    exportJobStore.getJob.mockResolvedValue(internalJob);
    exportJobStore.getOwnedJob.mockImplementation(
      async (_jobId: string, subjectId: string) => subjectId === SUBJECT_A ? internalJob : null,
    );
    exportJobStore.listJobs.mockResolvedValue([]);
    exportJobStore.cancel.mockResolvedValue({ ...internalJob, status: "canceled" });
  });

  it("does not create a job when Turnstile verification fails", async () => {
    vi.mocked(verifyTurnstileToken).mockRejectedValue(
      new AppError("BOT_VERIFICATION_FAILED", 403),
    );

    const response = await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "bad" }));

    expect(response.status).toBe(403);
    expect(exportJobStore.createJob).not.toHaveBeenCalled();
    expect(claimSecondExportTrial).not.toHaveBeenCalled();
    expect(getExportIpHmacSecret).not.toHaveBeenCalled();
  });

  it("normalizes the handle and creates a job", async () => {
    const response = await postJobs(jsonRequest({ handle: "@example.user", turnstileToken: "valid" }));

    expect(response.status).toBe(201);
    expect(exportJobStore.createJob).toHaveBeenCalledTimes(1);
    expect(claimSecondExportTrial).not.toHaveBeenCalled();
    expect(exportJobStore.createJob).toHaveBeenCalledWith({
      billingSubjectId: SUBJECT_A,
      ipHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      instagramHandle: "example.user",
      requestedRows: 10_000,
      maxTotalPages: 200,
    });
  });

  it("returns a retryable-at-midnight 429 for the fourth daily export", async () => {
    vi.stubEnv("SECOND_EXPORT_TRIAL_ENABLED", "true");
    exportJobStore.createJob.mockRejectedValue(new DailyExportLimitReachedError());

    const response = await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "valid" }));
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(claimSecondExportTrial).not.toHaveBeenCalled();
    expect(response.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(Number(response.headers.get("Retry-After"))).toBeLessThanOrEqual(86_400);
    expect(body).toEqual({
      error: {
        code: "DAILY_EXPORT_LIMIT_REACHED",
        message: "You've reached today's export limit. You can start up to 3 new exports per day. Please try again tomorrow.",
        retryAfter: Number(response.headers.get("Retry-After")),
      },
    });
  });

  it("returns a safe 409 when the canonical subject already has an active job", async () => {
    exportJobStore.createJob.mockRejectedValue(new ActiveExportJobExistsError());

    const response = await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "valid" }));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "ACTIVE_EXPORT_JOB_EXISTS",
        message: "An export is already in progress. Please resume or wait for it to finish.",
      },
    });
    expect(exportJobStore.createJob).toHaveBeenCalledTimes(1);
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });

  it("fails closed before job creation when a Free user has no trustworthy client IP", async () => {
    const request = new Request("http://localhost/api/instagram/export-jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-client-ip": "203.0.113.42" },
      body: JSON.stringify({ handle: "example.user", turnstileToken: "valid" }),
    });

    const response = await postJobs(request);

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "IP_RATE_LIMIT_UNAVAILABLE" } });
    expect(getOrCreateBillingIdentity).not.toHaveBeenCalled();
    expect(exportJobStore.createJob).not.toHaveBeenCalled();
  });

  it("does not call SocialCrawl during job creation", async () => {
    await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "valid" }));

    expect(exportJobStore.createJob).toHaveBeenCalledTimes(1);
    expect(fetchInstagramFollowers).not.toHaveBeenCalled();
  });

  it("keeps the ordinary allowance error when the experiment is off", async () => {
    exportJobStore.createJob.mockRejectedValueOnce(new AppError("ALLOWANCE_EXHAUSTED", 403));
    const response = await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "valid" }));
    expect(response.status).toBe(403);
    expect(claimSecondExportTrial).not.toHaveBeenCalled();
  });

  it("applies the bonus after verification and retries the same limited creation once", async () => {
    vi.stubEnv("SECOND_EXPORT_TRIAL_ENABLED", "true");
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      cookieSubjectId: SUBJECT_B, subjectId: SUBJECT_A, shouldSetCookie: true,
    });
    exportJobStore.createJob.mockRejectedValueOnce(new AppError("ALLOWANCE_EXHAUSTED", 403))
      .mockResolvedValueOnce({ ...internalJob, reservedRows: 50 });
    claimSecondExportTrial.mockResolvedValueOnce("bonus");
    const request = jsonRequest({ handle: "example.user", turnstileToken: "valid" });
    const response = await postJobs(request);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ reservedRows: 50 });
    expect(verifyTurnstileToken).toHaveBeenCalledTimes(1);
    expect(claimSecondExportTrial).toHaveBeenCalledExactlyOnceWith(SUBJECT_B);
    expect(exportJobStore.createJob.mock.calls).toHaveLength(2);
    expect(exportJobStore.createJob.mock.calls[0]).toEqual(exportJobStore.createJob.mock.calls[1]);
    expect(reportAction).toHaveBeenCalledWith(request, "exposure",
      `second_export_trial_v1:${SUBJECT_A}`, SUBJECT_A, { experiment: "second_export_trial_v1", variant: "bonus" });
    expect(fetchInstagramFollowerPage).not.toHaveBeenCalled();
  });

  it("records control exposure without granting a retry", async () => {
    vi.stubEnv("SECOND_EXPORT_TRIAL_ENABLED", "true");
    exportJobStore.createJob.mockRejectedValueOnce(new AppError("ALLOWANCE_EXHAUSTED", 403));
    claimSecondExportTrial.mockResolvedValueOnce("control");
    const response = await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "valid" }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "ALLOWANCE_EXHAUSTED" } });
    expect(exportJobStore.createJob).toHaveBeenCalledTimes(1);
    expect(reportAction).toHaveBeenCalledWith(expect.any(Request), "exposure", expect.any(String),
      SUBJECT_A, { experiment: "second_export_trial_v1", variant: "control" });
  });

  it("preserves the allowance response if the experiment RPC is unavailable", async () => {
    vi.stubEnv("SECOND_EXPORT_TRIAL_ENABLED", "true");
    exportJobStore.createJob.mockRejectedValueOnce(new AppError("ALLOWANCE_EXHAUSTED", 403));
    claimSecondExportTrial.mockRejectedValueOnce(new Error("missing routine"));
    const response = await postJobs(jsonRequest({ handle: "example.user", turnstileToken: "valid" }));
    expect(response.status).toBe(403);
    expect(exportJobStore.createJob).toHaveBeenCalledTimes(1);
    expect(reportAction).not.toHaveBeenCalled();
  });
});

describe("GET /api/instagram/export-jobs/[jobId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue(identityFor(SUBJECT_A));
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    exportJobStore.getJob.mockResolvedValue(internalJob);
    exportJobStore.getOwnedJob.mockImplementation(
      async (_jobId: string, subjectId: string) => subjectId === SUBJECT_A ? internalJob : null,
    );
  });

  it("does not return job data to a different billing subject", async () => {
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue(identityFor(SUBJECT_B));

    const response = await getJob(jobRequest(), {
      params: Promise.resolve({ jobId: internalJob.id }),
    });

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body).toMatchObject({ error: { code: "EXPORT_JOB_NOT_FOUND" } });
    expect(body).not.toHaveProperty("id");
  });

  it("returns a browser-safe DTO that hides internal fields", async () => {
    const response = await getJob(jobRequest(), {
      params: Promise.resolve({ jobId: internalJob.id }),
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ id: internalJob.id, status: "ready" });
    expect(body.diagnostics).toEqual({ providerRowsReceived: 0, uniqueRowsStored: 0, duplicateRowsDropped: 0, quotaRowsSkipped: 0, pagesFetched: 0, creditsUsed: 0 });
    expect(body).not.toHaveProperty("billingSubjectId");
    expect(body).not.toHaveProperty("usageId");
    expect(body).not.toHaveProperty("instagramHandle");
    expect(body).not.toHaveProperty("nextCursor");
    expect(body).not.toHaveProperty("leaseToken");
    expect(body).not.toHaveProperty("maxTotalPages");
  });

  it("returns aggregate diagnostics through the existing owner-scoped list route", async () => {
    exportJobStore.listJobs.mockResolvedValue([{
      ...internalJob,
      uniqueRows: 169,
      providerRowsReceived: 170,
      duplicateRowsDropped: 1,
      pagesFetched: 4,
      creditsUsed: 20,
    }]);
    const response = await getJobs(new Request("http://localhost/api/instagram/export-jobs"));
    expect(response.status).toBe(200);
    expect(exportJobStore.listJobs).toHaveBeenCalledWith(SUBJECT_A);
    const body = await response.json();
    expect(body.jobs[0].diagnostics).toEqual({ providerRowsReceived: 170, uniqueRowsStored: 169, duplicateRowsDropped: 1, quotaRowsSkipped: 0, pagesFetched: 4, creditsUsed: 20 });
    for (const field of ["nextCursor", "leaseToken", "billingSubjectId", "usageId"]) {
      expect(body.jobs[0]).not.toHaveProperty(field);
    }
    expect(fetchInstagramFollowerPage).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/instagram/export-jobs/[jobId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue(identityFor(SUBJECT_A));
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    exportJobStore.getJob.mockResolvedValue(internalJob);
    exportJobStore.getOwnedJob.mockImplementation(
      async (_jobId: string, subjectId: string) => subjectId === SUBJECT_A ? internalJob : null,
    );
    exportJobStore.cancel.mockResolvedValue({ ...internalJob, status: "canceled" });
  });

  it("cancels an owned job through the store", async () => {
    const response = await deleteJob(jobRequest("DELETE"), {
      params: Promise.resolve({ jobId: internalJob.id }),
    });

    expect(response.status).toBe(200);
    expect(exportJobStore.cancel).toHaveBeenCalledWith(internalJob.id, SUBJECT_A);
  });

  it("does not cancel a different owner's job", async () => {
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue(identityFor(SUBJECT_B));

    const response = await deleteJob(jobRequest("DELETE"), {
      params: Promise.resolve({ jobId: internalJob.id }),
    });

    expect(response.status).toBe(404);
    expect(exportJobStore.cancel).not.toHaveBeenCalled();
  });
});

describe("owner enforcement for continue and download", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue(identityFor(SUBJECT_B));
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    exportJobStore.getOwnedJob.mockResolvedValue(null);
  });

  it("rejects an unauthorized continue before SocialCrawl", async () => {
    const response = await continueJob(jobRequest("POST"), {
      params: Promise.resolve({ jobId: internalJob.id }),
    });

    expect(response.status).toBe(404);
    expect(fetchInstagramFollowerPage).not.toHaveBeenCalled();
    expect(exportJobStore.claimBatch).not.toHaveBeenCalled();
  });

  it("rejects an unauthorized download without reading rows", async () => {
    const response = await downloadJob(jobRequest(), {
      params: Promise.resolve({ jobId: internalJob.id }),
    });

    expect(response.status).toBe(404);
    expect(exportJobStore.getRows).not.toHaveBeenCalled();
  });
});
