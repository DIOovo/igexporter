import { describe, expect, it, vi } from "vitest";

import { ExportJobService } from "@/lib/export-jobs/service";
import { ExportJobLeaseConflictError, type ExportJobStore } from "@/lib/export-jobs/store";
import type {
  AppendExportJobPageInput,
  FinalizeExportJobInput,
  InternalExportJob,
} from "@/lib/export-jobs/types";
import {
  FollowerPaginationIntegrityError,
  type FetchInstagramFollowerPageOptions,
  type InstagramFollowerPage,
} from "@/lib/instagram/follower-page";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramFollower } from "@/types/instagram";

const JOB_ID = "00000000-0000-4000-8000-0000000000e1";
const SUBJECT_A = "00000000-0000-4000-8000-0000000000a1";
const SUBJECT_B = "00000000-0000-4000-8000-0000000000b2";

function cloneJob(job: InternalExportJob): InternalExportJob {
  return { ...job };
}

class MemoryExportJobStore implements ExportJobStore {
  job: InternalExportJob;
  rows: InstagramFollower[] = [];
  reservationCount = 1;
  settlementCount = 0;
  usageStatus: "reserved" | "committed" | "released" = "reserved";
  releaseCount = 0;
  cancelCount = 0;
  rowReads: Array<{ offset: number; limit: number }> = [];

  constructor(reservedRows: number, overrides: Partial<InternalExportJob> = {}) {
    this.job = {
      id: JOB_ID,
      billingSubjectId: SUBJECT_A,
      usageId: "00000000-0000-4000-8000-0000000000c3",
      instagramHandle: "example.user",
      status: "ready",
      reservedRows,
      uniqueRows: 0,
      pagesFetched: 0,
      creditsUsed: 0,
      nextCursor: null,
      hasMore: true,
      maxTotalPages: 200,
      stopReason: null,
      errorCode: null,
      leaseToken: null,
      leaseExpiresAt: null,
      activeExpiresAt: "2100-01-01T00:00:00.000Z",
      downloadExpiresAt: null,
      createdAt: "2026-09-11T00:00:00.000Z",
      updatedAt: "2026-09-11T00:00:00.000Z",
      completedAt: null,
      ...overrides,
    };
  }

  async createJob() {
    return cloneJob(this.job);
  }

  async getJob(jobId: string) {
    return jobId === this.job.id ? cloneJob(this.job) : null;
  }

  async getOwnedJob(jobId: string, billingSubjectId: string) {
    return jobId === this.job.id && billingSubjectId === this.job.billingSubjectId
      ? cloneJob(this.job)
      : null;
  }

  async listJobs(billingSubjectId: string) {
    return billingSubjectId === this.job.billingSubjectId ? [cloneJob(this.job)] : [];
  }

  async claimBatch(input: { jobId: string; billingSubjectId: string }) {
    if (input.jobId !== this.job.id || input.billingSubjectId !== this.job.billingSubjectId) {
      throw new Error("Export job not found.");
    }
    if (this.job.leaseToken !== null) throw new ExportJobLeaseConflictError();
    const leaseToken = `lease-${this.job.pagesFetched + 1}`;
    this.job = {
      ...this.job,
      status: "running",
      leaseToken,
      leaseExpiresAt: "2100-01-01T00:01:00.000Z",
    };
    return { job: cloneJob(this.job), leaseToken };
  }

  async appendPage(input: AppendExportJobPageInput) {
    if (this.job.leaseToken !== input.leaseToken) throw new Error("Lease mismatch.");
    if (
      input.expectedPage !== this.job.pagesFetched + 1
      || input.expectedCursor !== this.job.nextCursor
    ) {
      throw new Error("Checkpoint mismatch.");
    }

    const usernames = new Set(this.rows.map((row) => row.username.toLowerCase()));
    for (const row of input.rows) {
      if (this.rows.length >= this.job.reservedRows) break;
      const normalized = row.username.toLowerCase();
      if (usernames.has(normalized)) continue;
      usernames.add(normalized);
      this.rows.push({ ...row });
    }

    this.job = {
      ...this.job,
      uniqueRows: this.rows.length,
      pagesFetched: this.job.pagesFetched + 1,
      creditsUsed: this.job.creditsUsed + input.creditsUsed,
      nextCursor: input.hasMore ? input.nextCursor : null,
      hasMore: input.hasMore,
    };
    return { job: cloneJob(this.job), applied: true };
  }

  async releaseBatchLease(jobId: string, billingSubjectId: string, leaseToken: string) {
    if (
      jobId !== this.job.id
      || billingSubjectId !== this.job.billingSubjectId
      || leaseToken !== this.job.leaseToken
    ) {
      throw new Error("Lease mismatch.");
    }
    this.releaseCount += 1;
    this.job = { ...this.job, leaseToken: null, leaseExpiresAt: null };
  }

  async finalize(input: FinalizeExportJobInput) {
    if (input.jobId !== this.job.id || input.billingSubjectId !== this.job.billingSubjectId) {
      throw new Error("Export job not found.");
    }
    if (!["ready", "running"].includes(this.job.status)) return cloneJob(this.job);
    this.settlementCount += 1;
    this.usageStatus = input.status === "failed" && this.rows.length === 0
      ? "released"
      : "committed";
    const status = input.status === "failed" && this.rows.length > 0 ? "partial" : input.status;
    this.job = {
      ...this.job,
      status,
      stopReason: input.stopReason,
      errorCode: input.errorCode ?? null,
      leaseToken: null,
      leaseExpiresAt: null,
      completedAt: "2026-09-11T00:10:00.000Z",
      downloadExpiresAt: this.rows.length > 0 ? "2100-01-02T00:00:00.000Z" : null,
    };
    return cloneJob(this.job);
  }

  async cancel(jobId: string, billingSubjectId: string) {
    this.cancelCount += 1;
    if (jobId !== this.job.id || billingSubjectId !== this.job.billingSubjectId) {
      throw new Error("Export job not found.");
    }
    this.settlementCount += 1;
    this.job = {
      ...this.job,
      status: this.rows.length > 0 ? "partial" : "canceled",
      stopReason: "canceled",
      completedAt: "2026-09-11T00:10:00.000Z",
      downloadExpiresAt: this.rows.length > 0 ? "2100-01-02T00:00:00.000Z" : null,
    };
    return cloneJob(this.job);
  }

  async getRows(jobId: string, offset: number, limit: number) {
    if (jobId !== this.job.id) throw new Error("Export job not found.");
    this.rowReads.push({ offset, limit });
    return this.rows.slice(offset, offset + limit).map((row) => ({ ...row }));
  }

  async expire() {
    return 0;
  }
}

function service(
  store: MemoryExportJobStore,
  fetchFollowerPage: (options: FetchInstagramFollowerPageOptions) => Promise<InstagramFollowerPage>,
  overrides: { now?: () => number; pagesPerBatch?: number; batchTimeBudgetMs?: number } = {},
) {
  return new ExportJobService({
    store,
    fetchFollowerPage,
    getApiKey: () => "mock-api-key",
    now: overrides.now ?? (() => 0),
    pagesPerBatch: overrides.pagesPerBatch ?? 2,
    batchTimeBudgetMs: overrides.batchTimeBudgetMs ?? 40_000,
    downloadRowChunkSize: 500,
  });
}

function csvDataRowCount(csv: string): number {
  return csv.split("\r\n").filter((line) => line.length > 0).length - 1;
}

function pagedFollowerMock(totalRows: number, pageSizeFor: (page: number) => number) {
  const cursors: Array<string | undefined> = [];
  let produced = 0;
  let page = 0;
  const fetchFollowerPage = vi.fn(async (options: FetchInstagramFollowerPageOptions) => {
    const expectedCursor = page === 0 ? undefined : `cursor-${page}`;
    expect(options.cursor).toBe(expectedCursor);
    cursors.push(options.cursor);

    const count = Math.min(pageSizeFor(page), totalRows - produced);
    const followers = Array.from({ length: count }, (_, index) => ({
      username: `user_${produced + index}`,
      fullName: `User ${produced + index}`,
      profileUrl: `https://www.instagram.com/user_${produced + index}/`,
    }));
    produced += count;
    page += 1;
    const hasMore = produced < totalRows;
    return {
      followers,
      hasMore,
      nextCursor: hasMore ? `cursor-${page}` : undefined,
      creditsUsed: 5,
      pageSize: count,
    };
  });
  return { fetchFollowerPage, cursors };
}

async function driveToTerminal(
  exportService: ExportJobService,
  store: MemoryExportJobStore,
  fetchFollowerPage: ReturnType<typeof vi.fn>,
) {
  let maximumCallsPerContinue = 0;
  while (["ready", "running"].includes(store.job.status)) {
    const before = fetchFollowerPage.mock.calls.length;
    await exportService.continueJob(JOB_ID, SUBJECT_A);
    maximumCallsPerContinue = Math.max(
      maximumCallsPerContinue,
      fetchFollowerPage.mock.calls.length - before,
    );
  }
  return maximumCallsPerContinue;
}

describe("resumable export scale", () => {
  it.each([
    { label: "500 rows", rows: 500, pageSize: () => 50, expectedPages: 10 },
    { label: "3000 rows", rows: 3_000, pageSize: (page: number) => 45 + (page % 6), expectedPages: 64 },
    { label: "8000 rows", rows: 8_000, pageSize: () => 45, expectedPages: 178 },
  ])("exports exactly $label with continuous cursors and chunked CSV", async ({
    rows,
    pageSize,
    expectedPages,
  }) => {
    const store = new MemoryExportJobStore(rows);
    const pageMock = pagedFollowerMock(rows, pageSize);
    const exportService = service(store, pageMock.fetchFollowerPage);

    const maximumCallsPerContinue = await driveToTerminal(
      exportService,
      store,
      pageMock.fetchFollowerPage,
    );
    const download = await exportService.downloadJob(JOB_ID, SUBJECT_A);

    expect(store.job.status).toBe("completed");
    expect(store.job.uniqueRows).toBe(rows);
    expect(new Set(store.rows.map((row) => row.username)).size).toBe(rows);
    expect(store.job.pagesFetched).toBe(expectedPages);
    expect(store.job.pagesFetched).toBeLessThanOrEqual(200);
    expect(store.reservationCount).toBe(1);
    expect(store.settlementCount).toBe(1);
    expect(maximumCallsPerContinue).toBeLessThanOrEqual(2);
    expect(csvDataRowCount(download.csv)).toBe(rows);
    expect(store.rowReads.length).toBe(Math.ceil(rows / 500));
  });
});

describe("resumable export correctness", () => {
  it("resumes from the persisted cursor after a checkpointed response is lost", async () => {
    const store = new MemoryExportJobStore(200);
    const pageMock = pagedFollowerMock(200, () => 50);
    const exportService = service(store, pageMock.fetchFollowerPage);

    await exportService.continueJob(JOB_ID, SUBJECT_A); // Treat its HTTP response as lost.
    expect(store.job.pagesFetched).toBe(2);
    expect(store.job.nextCursor).toBe("cursor-2");

    await exportService.continueJob(JOB_ID, SUBJECT_A);

    expect(pageMock.cursors).toEqual([undefined, "cursor-1", "cursor-2", "cursor-3"]);
    expect(store.job.pagesFetched).toBe(4);
    expect(store.job.creditsUsed).toBe(20);
    expect(store.rows.length).toBe(200);
    expect(store.settlementCount).toBe(1);
  });

  it("releases the lease without advancing progress after a retryable upstream error", async () => {
    const store = new MemoryExportJobStore(500);
    const fetchFollowerPage = vi.fn(async () => {
      throw new AppError("UPSTREAM_UNAVAILABLE", 503);
    });
    const exportService = service(store, fetchFollowerPage);

    await expect(exportService.continueJob(JOB_ID, SUBJECT_A)).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    expect(store.job.pagesFetched).toBe(0);
    expect(store.job.creditsUsed).toBe(0);
    expect(store.rows).toHaveLength(0);
    expect(store.job.leaseToken).toBeNull();
    expect(store.releaseCount).toBe(1);
    expect(store.settlementCount).toBe(0);
  });

  it("releases the lease and stays resumable when the batch deadline is reached", async () => {
    const store = new MemoryExportJobStore(500);
    const fetchFollowerPage = vi.fn();
    const times = [0, 40_000];
    const exportService = service(store, fetchFollowerPage, {
      now: () => times.shift() ?? 40_000,
    });

    const job = await exportService.continueJob(JOB_ID, SUBJECT_A);

    expect(job.status).toBe("running");
    expect(fetchFollowerPage).not.toHaveBeenCalled();
    expect(store.job.leaseToken).toBeNull();
    expect(store.settlementCount).toBe(0);
  });

  it("fails and releases a zero-row reservation on pagination integrity failure", async () => {
    const store = new MemoryExportJobStore(500);
    const exportService = service(store, vi.fn(async () => {
      throw new FollowerPaginationIntegrityError();
    }));

    const job = await exportService.continueJob(JOB_ID, SUBJECT_A);

    expect(job.status).toBe("failed");
    expect(job.stopReason).toBe("pagination_integrity");
    expect(job.downloadExpiresAt).toBeNull();
    expect(store.settlementCount).toBe(1);
    expect(store.usageStatus).toBe("released");
  });

  it("settles persisted rows as a downloadable partial on pagination integrity failure", async () => {
    const store = new MemoryExportJobStore(500);
    const fetchFollowerPage = vi.fn()
      .mockResolvedValueOnce({
        followers: [{ username: "one" }],
        hasMore: true,
        nextCursor: "cursor-1",
        creditsUsed: 5,
        pageSize: 50,
      })
      .mockRejectedValueOnce(new FollowerPaginationIntegrityError());
    const exportService = service(store, fetchFollowerPage);

    const job = await exportService.continueJob(JOB_ID, SUBJECT_A);
    const download = await exportService.downloadJob(JOB_ID, SUBJECT_A);

    expect(job.status).toBe("partial");
    expect(job.uniqueRows).toBe(1);
    expect(job.stopReason).toBe("pagination_integrity");
    expect(csvDataRowCount(download.csv)).toBe(1);
    expect(store.settlementCount).toBe(1);
  });

  it("allows only one concurrent continuation to call SocialCrawl", async () => {
    const store = new MemoryExportJobStore(500);
    let resolvePage!: (page: InstagramFollowerPage) => void;
    const pendingPage = new Promise<InstagramFollowerPage>((resolve) => {
      resolvePage = resolve;
    });
    const fetchFollowerPage = vi.fn(() => pendingPage);
    const exportService = service(store, fetchFollowerPage, { pagesPerBatch: 1 });

    const first = exportService.continueJob(JOB_ID, SUBJECT_A);
    await vi.waitFor(() => expect(fetchFollowerPage).toHaveBeenCalledTimes(1));
    await expect(exportService.continueJob(JOB_ID, SUBJECT_A)).rejects.toMatchObject({
      code: "EXPORT_JOB_BUSY",
    });
    expect(fetchFollowerPage).toHaveBeenCalledTimes(1);
    expect(store.job.pagesFetched).toBe(0);

    resolvePage({
      followers: [{ username: "one" }],
      hasMore: true,
      nextCursor: "cursor-1",
      creditsUsed: 5,
      pageSize: 50,
    });
    await first;
    expect(store.job.pagesFetched).toBe(1);
  });

  it("counts and bills only unique usernames across pages", async () => {
    const store = new MemoryExportJobStore(10);
    const fetchFollowerPage = vi.fn()
      .mockResolvedValueOnce({
        followers: [{ username: "same" }, { username: "unique" }],
        hasMore: true,
        nextCursor: "cursor-1",
        creditsUsed: 5,
        pageSize: 2,
      })
      .mockResolvedValueOnce({
        followers: [{ username: "SAME" }, { username: "third" }],
        hasMore: false,
        nextCursor: undefined,
        creditsUsed: 5,
        pageSize: 2,
      });
    const exportService = service(store, fetchFollowerPage);

    const job = await exportService.continueJob(JOB_ID, SUBJECT_A);

    expect(job.status).toBe("completed");
    expect(job.uniqueRows).toBe(3);
    expect(store.rows.map((row) => row.username)).toEqual(["same", "unique", "third"]);
    expect(store.settlementCount).toBe(1);
  });

  it("rejects status, continue, cancel and download for a different canonical owner", async () => {
    const store = new MemoryExportJobStore(500);
    const fetchFollowerPage = vi.fn();
    const exportService = service(store, fetchFollowerPage);

    await expect(exportService.getOwnedJob(JOB_ID, SUBJECT_B)).rejects.toMatchObject({ code: "EXPORT_JOB_NOT_FOUND" });
    await expect(exportService.continueJob(JOB_ID, SUBJECT_B)).rejects.toMatchObject({ code: "EXPORT_JOB_NOT_FOUND" });
    await expect(exportService.cancelJob(JOB_ID, SUBJECT_B)).rejects.toMatchObject({ code: "EXPORT_JOB_NOT_FOUND" });
    await expect(exportService.downloadJob(JOB_ID, SUBJECT_B)).rejects.toMatchObject({ code: "EXPORT_JOB_NOT_FOUND" });
    expect(fetchFollowerPage).not.toHaveBeenCalled();
    expect(store.cancelCount).toBe(0);
    expect(store.job.pagesFetched).toBe(0);
  });
});
