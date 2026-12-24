import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_MAX_PAGES,
  EXPORT_JOB_BATCH_TIME_BUDGET_MS,
  EXPORT_JOB_MAX_TOTAL_PAGES,
  EXPORT_JOB_PAGES_PER_BATCH,
  EXPORT_TIME_BUDGET_MS,
  REQUEST_TIMEOUT_MS,
} from "@/lib/config";
import { toPublicExportJob, type InternalExportJob } from "@/lib/export-jobs/types";

const internalJob: InternalExportJob = {
  id: "00000000-0000-4000-8000-000000000001",
  billingSubjectId: "00000000-0000-4000-8000-000000000002",
  usageId: "00000000-0000-4000-8000-000000000003",
  instagramHandle: "example.user",
  status: "completed",
  reservedRows: 500,
  uniqueRows: 120,
  providerRowsReceived: 0,
  duplicateRowsDropped: 0,
  quotaRowsSkipped: 0,
  pagesFetched: 3,
  creditsUsed: 15,
  nextCursor: "server-only-cursor",
  hasMore: false,
  maxTotalPages: 200,
  stopReason: "complete",
  errorCode: null,
  leaseToken: "lease-token-secret",
  leaseExpiresAt: "2026-09-11T00:01:15.000Z",
  activeExpiresAt: "2026-09-11T01:00:00.000Z",
  downloadExpiresAt: "2026-09-11T02:00:00.000Z",
  createdAt: "2026-09-11T00:00:00.000Z",
  updatedAt: "2026-09-11T00:01:00.000Z",
  completedAt: "2026-09-11T00:02:00.000Z",
};

describe("resumable export configuration", () => {
  it("defines a dedicated per-batch page count and time budget", () => {
    expect(EXPORT_JOB_PAGES_PER_BATCH).toBe(2);
    expect(EXPORT_JOB_BATCH_TIME_BUDGET_MS).toBe(40_000);
  });

  it("keeps the synchronous export limits unchanged", () => {
    expect(EXPORT_JOB_MAX_TOTAL_PAGES).toBe(200);
    expect(DEFAULT_MAX_PAGES).toBe(100);
    expect(REQUEST_TIMEOUT_MS).toBe(20_000);
    expect(EXPORT_TIME_BUDGET_MS).toBe(120_000);
  });

  it("does not reuse the synchronous export time budget for resumable batches", () => {
    expect(EXPORT_JOB_BATCH_TIME_BUDGET_MS).not.toBe(EXPORT_TIME_BUDGET_MS);
  });
});

describe("toPublicExportJob", () => {
  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-11T01:59:59.999Z"));
  });

  afterEach(() => vi.restoreAllMocks());

  it("exposes exactly the browser-safe fields", () => {
    const dto = toPublicExportJob(internalJob);

    expect(Object.keys(dto).sort()).toEqual([
      "activeExpiresAt",
      "completedAt",
      "creditsUsed",
      "diagnostics",
      "downloadReady",
      "exportedRows",
      "hasMore",
      "id",
      "pagesFetched",
      "reservedRows",
      "status",
      "stopReason",
    ]);
  });

  it("never includes internal cursor, lease or billing/usage identifiers", () => {
    const dto = toPublicExportJob(internalJob);

    expect(dto).not.toHaveProperty("nextCursor");
    expect(dto).not.toHaveProperty("leaseToken");
    expect(dto).not.toHaveProperty("billingSubjectId");
    expect(dto).not.toHaveProperty("usageId");
    expect(dto).not.toHaveProperty("instagramHandle");
    expect(dto).not.toHaveProperty("maxTotalPages");
    expect(JSON.stringify(dto)).not.toMatch(/cursor|lease|billingSubject|usageId|instagram/i);
  });

  it("maps exported rows and download readiness from internal state", () => {
    const dto = toPublicExportJob(internalJob);

    expect(dto.exportedRows).toBe(internalJob.uniqueRows);
    expect(dto.reservedRows).toBe(internalJob.reservedRows);
    expect(dto.pagesFetched).toBe(internalJob.pagesFetched);
    expect(dto.creditsUsed).toBe(internalJob.creditsUsed);
    expect(dto.stopReason).toBe("complete");
    expect(dto.downloadReady).toBe(true);
    expect(dto.diagnostics).toEqual({
      providerRowsReceived: 0,
      uniqueRowsStored: 120,
      duplicateRowsDropped: 0,
      quotaRowsSkipped: 0,
      pagesFetched: 3,
      creditsUsed: 15,
    });
  });

  it("reports the download as not ready before finalization", () => {
    const dto = toPublicExportJob({ ...internalJob, downloadExpiresAt: null });

    expect(dto.downloadReady).toBe(false);
  });

  it.each(["completed", "partial"] as const)("marks a %s CSV unavailable at its exact expiry", (status) => {
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-09-11T02:00:00.000Z"));

    expect(toPublicExportJob({ ...internalJob, status }).downloadReady).toBe(false);
  });

  it("requires a finalized export with rows and a valid future download expiry", () => {
    expect(toPublicExportJob({ ...internalJob, status: "running" }).downloadReady).toBe(false);
    expect(toPublicExportJob({ ...internalJob, uniqueRows: 0 }).downloadReady).toBe(false);
    expect(toPublicExportJob({ ...internalJob, downloadExpiresAt: "invalid" }).downloadReady).toBe(false);
  });
});
