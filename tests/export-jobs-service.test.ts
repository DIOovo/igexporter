import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportJobService } from "@/lib/export-jobs/service";
import { ExportJobLeaseConflictError, type ExportJobStore } from "@/lib/export-jobs/store";
import type {
  AppendExportJobPageInput,
  FinalizeExportJobInput,
  InternalExportJob,
} from "@/lib/export-jobs/types";
import { toPublicExportJob } from "@/lib/export-jobs/types";
import {
  FollowerPaginationIntegrityError,
  fetchInstagramFollowerPage,
  type FetchInstagramFollowerPageOptions,
  type InstagramFollowerPage,
} from "@/lib/instagram/follower-page";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramFollower } from "@/types/instagram";

const JOB_ID = "00000000-0000-4000-8000-0000000000e1";
const SUBJECT_A = "00000000-0000-4000-8000-0000000000a1";
const SUBJECT_B = "00000000-0000-4000-8000-0000000000b2";

vi.mock("@/lib/pvuv/server", () => ({ reportExportJob: vi.fn() }));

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
  pageDiagnostics: Array<{
    page_number: number;
    provider_items_count: number;
    reported_page_size: number;
    inserted_unique_rows: number;
    duplicate_rows_dropped: number;
    quota_rows_skipped: number;
    credits_used: number;
    has_more: boolean;
  }> = [];
  private lastInputCursor: string | null = null;

  constructor(reservedRows: number, overrides: Partial<InternalExportJob> = {}) {
    this.job = {
      id: JOB_ID,
      billingSubjectId: SUBJECT_A,
      usageId: "00000000-0000-4000-8000-0000000000c3",
      instagramHandle: "example.user",
      status: "ready",
      reservedRows,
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
    if (input.expectedPage === this.job.pagesFetched && input.expectedCursor === this.lastInputCursor) {
      return { job: cloneJob(this.job), applied: false };
    }
    if (
      input.expectedPage !== this.job.pagesFetched + 1
      || input.expectedCursor !== this.job.nextCursor
    ) {
      throw new Error("Checkpoint mismatch.");
    }

    const usernames = new Set(this.rows.map((row) => row.username.toLowerCase()));
    let processed = 0;
    let inserted = 0;
    let duplicates = 0;
    for (const row of input.rows) {
      if (this.rows.length >= this.job.reservedRows) break;
      processed += 1;
      const normalized = row.username.toLowerCase();
      if (usernames.has(normalized)) {
        duplicates += 1;
        continue;
      }
      usernames.add(normalized);
      this.rows.push({ ...row });
      inserted += 1;
    }
    const skipped = input.rows.length - processed;
    this.lastInputCursor = input.expectedCursor;
    this.pageDiagnostics.push({
      page_number: input.expectedPage,
      provider_items_count: input.rows.length,
      reported_page_size: input.pageSize,
      inserted_unique_rows: inserted,
      duplicate_rows_dropped: duplicates,
      quota_rows_skipped: skipped,
      credits_used: input.creditsUsed,
      has_more: input.hasMore,
    });

    this.job = {
      ...this.job,
      uniqueRows: this.rows.length,
      providerRowsReceived: this.job.providerRowsReceived + input.rows.length,
      duplicateRowsDropped: this.job.duplicateRowsDropped + duplicates,
      quotaRowsSkipped: this.job.quotaRowsSkipped + skipped,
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

describe("read-only export preview", () => {
  it.each(["completed", "partial"] as const)("returns at most ten owned %s rows without provider or ledger calls", async (status) => {
    const store = new MemoryExportJobStore(200, { status, uniqueRows: 20, downloadExpiresAt: "2100-01-01T00:00:00Z" });
    store.rows = Array.from({ length: 20 }, (_, i) => ({ username: `user${i}` }));
    const provider = vi.fn();
    expect(await service(store, provider).previewJob(JOB_ID, SUBJECT_A)).toHaveLength(10);
    expect(store.rowReads).toEqual([{ offset: 0, limit: 10 }]);
    expect(provider).not.toHaveBeenCalled();
    expect(store.settlementCount).toBe(0);
    expect(store.releaseCount).toBe(0);
    await expect(service(store, provider).previewJob(JOB_ID, SUBJECT_B)).rejects.toMatchObject({ status: 404 });
  });
  it.each(["completed", "partial"] as const)("browses %s rows within the settled result without additional collection or charges", async (status) => {
    const store = new MemoryExportJobStore(200, { status, uniqueRows: 52, downloadExpiresAt: "2100-01-01T00:00:00Z" });
    store.rows = Array.from({ length: 60 }, (_, index) => ({ username: `user${index}` }));
    const provider = vi.fn();
    const jobs = service(store, provider);

    const first = await jobs.getFollowerListPage(JOB_ID, SUBJECT_A, 0);
    expect(first).toMatchObject({ totalRows: 52, nextOffset: 25 });
    expect(first.rows).toHaveLength(25);
    const second = await jobs.getFollowerListPage(JOB_ID, SUBJECT_A, 25);
    expect(second.nextOffset).toBe(50);
    expect(second.rows[0].username).toBe("user25");
    const final = await jobs.getFollowerListPage(JOB_ID, SUBJECT_A, 50);
    expect(final.nextOffset).toBeNull();
    expect(final.rows.map(({ username }) => username)).toEqual(["user50", "user51"]);
    expect(await jobs.getFollowerListPage(JOB_ID, SUBJECT_A, 52)).toEqual({ rows: [], totalRows: 52, nextOffset: null });
    await expect(jobs.getFollowerListPage(JOB_ID, SUBJECT_B, 25)).rejects.toMatchObject({ status: 404 });
    expect(store.rowReads).toEqual([{ offset: 0, limit: 25 }, { offset: 25, limit: 25 }, { offset: 50, limit: 2 }]);
    expect(provider).not.toHaveBeenCalled();
    expect(store.settlementCount).toBe(0);
    expect(store.releaseCount).toBe(0);
  });

  it("rejects browsing an expired result without reading its rows", async () => {
    const store = new MemoryExportJobStore(200, { status: "completed", uniqueRows: 20, downloadExpiresAt: "1970-01-01T00:00:00Z" });
    await expect(service(store, vi.fn()).getFollowerListPage(JOB_ID, SUBJECT_A, 0)).rejects.toMatchObject({ status: 409 });
    expect(store.rowReads).toEqual([]);
  });

  it("returns every CSV field for the owned preview without internal metadata", async () => {
    const store = new MemoryExportJobStore(200, { status: "partial", uniqueRows: 1, downloadExpiresAt: "2100-01-01T00:00:00Z" });
    const follower = {
      username: "example", fullName: "Example", followersCount: 0,
      profileUrl: "https://www.instagram.com/example/", avatarUrl: "https://example.com/avatar.jpg",
      verified: false, instagramUserId: "90071992547409931", isPrivate: true,
    };
    store.rows = [{ ...follower, internalRowId: "private" } as typeof follower];
    const [row] = await service(store, vi.fn()).previewJob(JOB_ID, SUBJECT_A);
    expect(row).toEqual(follower);
  });
  it.each(["ready", "running", "failed"] as const)("rejects %s", async (status) => {
    const store = new MemoryExportJobStore(200, { status, uniqueRows: 20, downloadExpiresAt: "2100-01-01T00:00:00Z" });
    await expect(service(store, vi.fn()).previewJob(JOB_ID, SUBJECT_A)).rejects.toMatchObject({ status: 409 });
    expect(store.rowReads).toEqual([]);
  });
  it("rejects expired or empty results", async () => {
    for (const uniqueRows of [0, 10]) {
      const store = new MemoryExportJobStore(200, { status: "completed", uniqueRows, downloadExpiresAt: "1970-01-01T00:00:00Z" });
      await expect(service(store, vi.fn()).previewJob(JOB_ID, SUBJECT_A)).rejects.toMatchObject({ status: 409 });
    }
  });
});

describe("end-of-pagination coverage", () => {
  it("passes the source total and incompleteness evidence into the atomic checkpoint", async () => {
    const store = new MemoryExportJobStore(200);
    const append = vi.spyOn(store, "appendPage");
    const provider = vi.fn().mockResolvedValue({
      followers: [{ username: "first" }], hasMore: true, nextCursor: "page-two",
      pageSize: 50, creditsUsed: 5, total: 5_678, dropped: 1,
    });
    await service(store, provider, { pagesPerBatch: 1 }).continueJob(JOB_ID, SUBJECT_A);
    expect(append).toHaveBeenCalledWith(expect.objectContaining({ reportedTotal: 5_678, coverageIncomplete: true }));
  });

  it.each([
    { uniqueRows: 50, stopReason: "upstream_shortfall", status: "partial", canDownload: true },
    { uniqueRows: 0, stopReason: "upstream_shortfall", status: "failed", canDownload: false },
    { uniqueRows: 200, stopReason: "allowance_limit", status: "partial", canDownload: true },
    { uniqueRows: 200, stopReason: null, status: "completed", canDownload: true },
  ])("resumes a terminal checkpoint with $uniqueRows rows and cause $stopReason as $status", async ({ uniqueRows, stopReason, status, canDownload }) => {
    const store = new MemoryExportJobStore(200, { status: "running", hasMore: false, pagesFetched: 1, uniqueRows, stopReason });
    store.rows = Array.from({ length: uniqueRows }, (_, index) => ({ username: `row_${index}` }));
    const provider = vi.fn();
    const exportService = service(store, provider);
    const result = await exportService.continueJob(JOB_ID, SUBJECT_A);
    expect(result).toMatchObject({ status, stopReason: stopReason ?? "complete", uniqueRows });
    expect(Boolean(result.downloadExpiresAt)).toBe(canDownload);
    expect((await exportService.continueJob(JOB_ID, SUBJECT_A)).status).toBe(status);
    expect(store.settlementCount).toBe(1);
    expect(store.usageStatus).toBe(canDownload ? "committed" : "released");
    expect(provider).not.toHaveBeenCalled();
  });
});

describe("persisted export diagnostics (mock checkpoints only)", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      throw new Error("Real network requests are forbidden in diagnostic tests.");
    });
  });

  afterEach(() => vi.restoreAllMocks());

  async function append(store: MemoryExportJobStore, names: string[]) {
    const claim = store.job.leaseToken === null
      ? await store.claimBatch({ jobId: JOB_ID, billingSubjectId: SUBJECT_A })
      : { leaseToken: store.job.leaseToken };
    const input: AppendExportJobPageInput = {
      jobId: JOB_ID,
      billingSubjectId: SUBJECT_A,
      leaseToken: claim.leaseToken,
      expectedPage: store.job.pagesFetched + 1,
      expectedCursor: store.job.nextCursor,
      nextCursor: `cursor-${store.job.pagesFetched + 1}`,
      hasMore: true,
      pageSize: 50,
      creditsUsed: 5,
      rows: names.map((username) => ({ username })),
    };
    await store.appendPage(input);
    return input;
  }

  it.each([
    { label: "normal page", pages: [["alice", "bob", "carol"]], raw: 3, unique: 3, duplicates: 0, lastInserted: 3 },
    { label: "same-page duplicate", pages: [["alice", "bob", "alice"]], raw: 3, unique: 2, duplicates: 1, lastInserted: 2 },
    { label: "cross-page duplicate", pages: [["alice", "bob"], ["bob", "carol"]], raw: 4, unique: 3, duplicates: 1, lastInserted: 1 },
    { label: "case-insensitive duplicate", pages: [["Alice"], ["alice"]], raw: 2, unique: 1, duplicates: 1, lastInserted: 0 },
  ])("counts $label without confusing reported page size and items", async ({ pages, raw, unique, duplicates, lastInserted }) => {
    const store = new MemoryExportJobStore(500);
    for (const names of pages) await append(store, names);
    expect(store.job).toMatchObject({
      providerRowsReceived: raw, uniqueRows: unique,
      duplicateRowsDropped: duplicates, quotaRowsSkipped: 0,
    });
    expect(store.pageDiagnostics).toHaveLength(pages.length);
    expect(store.pageDiagnostics[pages.length - 1]).toMatchObject({
      provider_items_count: pages.at(-1)!.length,
      reported_page_size: 50,
      inserted_unique_rows: lastInserted,
      duplicate_rows_dropped: duplicates,
      quota_rows_skipped: 0,
      credits_used: 5,
      has_more: true,
    });
  });

  it("counts unattempted allowance rows as quota skips, not duplicates", async () => {
    const store = new MemoryExportJobStore(3);
    await append(store, ["first", "second"]);
    await append(store, ["a", "b", "c"]);
    expect(store.job).toMatchObject({ providerRowsReceived: 5, uniqueRows: 3, duplicateRowsDropped: 0, quotaRowsSkipped: 2 });
    expect(store.pageDiagnostics[1]).toMatchObject({ provider_items_count: 3, inserted_unique_rows: 1, duplicate_rows_dropped: 0, quota_rows_skipped: 2 });
  });

  it("does not repeat any diagnostic, page or credit counter on checkpoint replay", async () => {
    const store = new MemoryExportJobStore(500);
    const input = await append(store, ["alice", "bob"]);
    const before = cloneJob(store.job);
    const result = await store.appendPage(input);
    expect(result.applied).toBe(false);
    expect(store.job).toEqual(before);
    expect(store.job).toMatchObject({ providerRowsReceived: 2, pagesFetched: 1, creditsUsed: 5 });
    expect(store.pageDiagnostics).toHaveLength(1);
    expect(store.rows).toHaveLength(2);
  });

  it.each([
    { rawCount: 170, duplicateCount: 1, pageCounts: [50, 50, 50, 20] },
    { rawCount: 169, duplicateCount: 0, pageCounts: [50, 50, 50, 19] },
  ])("distinguishes $rawCount raw items from 169 unique persisted followers", async ({ rawCount, duplicateCount, pageCounts }) => {
    const names = Array.from({ length: 169 }, (_, index) => `user_${index}`);
    if (duplicateCount) names.push("user_0");
    const store = new MemoryExportJobStore(500);
    let pageIndex = 0;
    let offset = 0;
    const fetchPage = vi.fn(async (path: string) => {
      const query = new URL(path, "https://mock.invalid").searchParams;
      expect(query.get("coverage")).toBe("full");
      expect(query.get("cursor")).toBe(pageIndex === 0 ? null : `opaque+${pageIndex}=`);
      const count = pageCounts[pageIndex];
      const items = names.slice(offset, offset + count).map((username) => ({ author: { username } }));
      offset += count;
      pageIndex += 1;
      return {
        success: true,
        data: { items },
        credits_used: 5,
        pagination: { page_size: 50, has_more: pageIndex < 4, next_cursor: pageIndex < 4 ? `opaque+${pageIndex}=` : undefined },
      };
    });
    const exporter = service(store, (options) => fetchInstagramFollowerPage({ ...options, fetchPage }));
    while (["ready", "running"].includes(store.job.status)) await exporter.continueJob(JOB_ID, SUBJECT_A);
    expect(store.job).toMatchObject({ status: "completed", hasMore: false, stopReason: "complete", uniqueRows: 169, providerRowsReceived: rawCount, duplicateRowsDropped: duplicateCount, quotaRowsSkipped: 0 });
    expect(store.pageDiagnostics.map((row) => row.provider_items_count)).toEqual(pageCounts);
    expect(toPublicExportJob(store.job).diagnostics).toEqual({ providerRowsReceived: rawCount, uniqueRowsStored: 169, duplicateRowsDropped: duplicateCount, quotaRowsSkipped: 0, pagesFetched: 4, creditsUsed: 20 });
    expect(fetchPage).toHaveBeenCalledTimes(4);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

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
