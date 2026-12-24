import { reportExportJob } from "@/lib/pvuv/server";
import "server-only";

import {
  EXPORT_JOB_BATCH_TIME_BUDGET_MS,
  EXPORT_JOB_PAGES_PER_BATCH,
  getServerConfig,
} from "@/lib/config";
import { generateFollowersCsv } from "@/lib/csv/generate-followers-csv";
import { FOLLOWER_VIEWER_PAGE_SIZE } from "@/lib/export-jobs/constants";
import {
  ExportJobLeaseConflictError,
  getExportJobStore,
  type ExportJobStore,
} from "@/lib/export-jobs/store";
import { isExportJobDownloadable, type ExportJobTerminalStatus, type InternalExportJob } from "@/lib/export-jobs/types";
import {
  FollowerPaginationIntegrityError,
  fetchInstagramFollowerPage,
  type FetchInstagramFollowerPageOptions,
} from "@/lib/instagram/follower-page";
import { AppError } from "@/lib/socialcrawl/errors";
import type { InstagramFollower } from "@/types/instagram";

const DOWNLOAD_ROW_CHUNK_SIZE = 500;
const ACTIVE_STATUSES = new Set<InternalExportJob["status"]>(["ready", "running"]);

type FetchFollowerPage = (
  options: FetchInstagramFollowerPageOptions,
) => ReturnType<typeof fetchInstagramFollowerPage>;

export interface ExportJobServiceDependencies {
  store: ExportJobStore;
  fetchFollowerPage: FetchFollowerPage;
  getApiKey: () => string;
  now: () => number;
  pagesPerBatch: number;
  batchTimeBudgetMs: number;
  downloadRowChunkSize: number;
}

export interface ExportJobDownload {
  job: InternalExportJob;
  csv: string;
  filename: string;
}

interface TerminalDecision {
  status: ExportJobTerminalStatus;
  stopReason: string;
}

function isActive(job: InternalExportJob): boolean {
  return ACTIVE_STATUSES.has(job.status);
}

function terminalDecision(job: InternalExportJob): TerminalDecision | null {
  if (!job.hasMore) {
    if (job.stopReason === "upstream_shortfall") {
      return { status: job.uniqueRows > 0 ? "partial" : "failed", stopReason: job.stopReason };
    }
    if (job.stopReason === "allowance_limit") {
      return { status: "partial", stopReason: job.stopReason };
    }
    return { status: "completed", stopReason: "complete" };
  }
  if (job.uniqueRows >= job.reservedRows) {
    return { status: "partial", stopReason: "allowance_limit" };
  }
  if (job.pagesFetched >= job.maxTotalPages) {
    return { status: "partial", stopReason: "max_pages" };
  }
  return null;
}

function assertValidJobId(jobId: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
  }
}

export class ExportJobService {
  constructor(private readonly dependencies: ExportJobServiceDependencies) {}

  private async finalize(input: Parameters<ExportJobStore["finalize"]>[0]) {
    const job = await this.dependencies.store.finalize(input);
    await reportExportJob(job);
    return job;
  }

  async getOwnedJob(jobId: string, billingSubjectId: string): Promise<InternalExportJob> {
    assertValidJobId(jobId);
    const job = await this.dependencies.store.getOwnedJob(jobId, billingSubjectId);
    if (!job) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    return job;
  }

  async cancelJob(jobId: string, billingSubjectId: string): Promise<InternalExportJob> {
    await this.getOwnedJob(jobId, billingSubjectId);
    const job = await this.dependencies.store.cancel(jobId, billingSubjectId);
    await reportExportJob(job);
    return job;
  }

  async continueJob(jobId: string, billingSubjectId: string): Promise<InternalExportJob> {
    let job = await this.getOwnedJob(jobId, billingSubjectId);
    if (!isActive(job)) { await reportExportJob(job); return job; }

    const beforeClaim = terminalDecision(job);
    if (beforeClaim) {
      return this.finalize({
        jobId,
        billingSubjectId,
        ...beforeClaim,
      });
    }

    let leaseToken: string;
    try {
      const claim = await this.dependencies.store.claimBatch({ jobId, billingSubjectId });
      job = claim.job;
      leaseToken = claim.leaseToken;
    } catch (error) {
      if (error instanceof ExportJobLeaseConflictError) {
        throw new AppError("EXPORT_JOB_BUSY", 409, { cause: error });
      }

      // The job may have become terminal between the ownership read and claim.
      const current = await this.dependencies.store.getOwnedJob(jobId, billingSubjectId);
      if (current && !isActive(current)) return current;
      throw error;
    }

    const deadline = this.dependencies.now() + this.dependencies.batchTimeBudgetMs;
    let leaseHeld = true;

    const releaseLease = async () => {
      if (!leaseHeld) return;
      leaseHeld = false;
      try {
        await this.dependencies.store.releaseBatchLease(jobId, billingSubjectId, leaseToken);
      } catch {
        // The bounded database lease remains the recovery mechanism if an explicit
        // release is interrupted. Never hide the original upstream/service error.
      }
    };

    try {
      const apiKey = this.dependencies.getApiKey();

      for (let pageInBatch = 0; pageInBatch < this.dependencies.pagesPerBatch; pageInBatch += 1) {
        if (this.dependencies.now() >= deadline) break;

        const decision = terminalDecision(job);
        if (decision) {
          const finalized = await this.finalize({
            jobId,
            billingSubjectId,
            ...decision,
          });
          leaseHeld = false;
          return finalized;
        }

        let page;
        try {
          page = await this.dependencies.fetchFollowerPage({
            handle: job.instagramHandle,
            ...(job.nextCursor !== null ? { cursor: job.nextCursor } : {}),
            apiKey,
            deadline,
            diagnosticContext: { jobId },
          });
        } catch (error) {
          if (error instanceof FollowerPaginationIntegrityError) {
            const finalized = await this.finalize({
              jobId,
              billingSubjectId,
              status: job.uniqueRows > 0 ? "partial" : "failed",
              stopReason: "pagination_integrity",
              errorCode: "UPSTREAM_INVALID_RESPONSE",
            });
            leaseHeld = false;
            return finalized;
          }
          throw error;
        }

        const checkpoint = await this.dependencies.store.appendPage({
          jobId,
          billingSubjectId,
          leaseToken,
          expectedPage: job.pagesFetched + 1,
          expectedCursor: job.nextCursor,
          nextCursor: page.nextCursor ?? null,
          hasMore: page.hasMore,
          pageSize: page.pageSize,
          creditsUsed: page.creditsUsed,
          rows: page.followers,
          reportedTotal: page.total,
          coverageIncomplete: page.truncated === true || (page.dropped ?? 0) > 0,
        });
        job = checkpoint.job;
        if (job.pagesFetched === 1) await reportExportJob(job);

        const afterCheckpoint = terminalDecision(job);
        if (afterCheckpoint) {
          const finalized = await this.finalize({
            jobId,
            billingSubjectId,
            ...afterCheckpoint,
          });
          leaseHeld = false;
          return finalized;
        }
      }

      await releaseLease();
      return job;
    } catch (error) {
      await releaseLease();
      throw error;
    }
  }

  private async previewRows(jobId: string, billingSubjectId: string, offset: number, pageSize: number) {
    const job = await this.getOwnedJob(jobId, billingSubjectId);
    if (!isExportJobDownloadable(job, this.dependencies.now())) {
      throw new AppError("EXPORT_JOB_NOT_DOWNLOADABLE", 409);
    }

    const limit = Math.min(pageSize, job.uniqueRows - offset);
    const rows = limit > 0 ? await this.dependencies.store.getRows(job.id, offset, limit) : [];
    return {
      rows: rows.slice(0, Math.max(0, limit)).map(({ username, fullName, followersCount, profileUrl, avatarUrl, verified, instagramUserId, isPrivate }) => ({
        username, fullName, followersCount, profileUrl, avatarUrl, verified, instagramUserId, isPrivate,
      })),
      totalRows: job.uniqueRows,
    };
  }

  async previewJob(jobId: string, billingSubjectId: string) {
    const { rows } = await this.previewRows(jobId, billingSubjectId, 0, 10);
    return rows;
  }

  async getFollowerListPage(jobId: string, billingSubjectId: string, offset: number) {
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new RangeError("Invalid follower list offset.");
    }

    const page = await this.previewRows(jobId, billingSubjectId, offset, FOLLOWER_VIEWER_PAGE_SIZE);
    const nextOffset = offset + page.rows.length;
    return { ...page, nextOffset: page.rows.length > 0 && nextOffset < page.totalRows ? nextOffset : null };
  }

  async downloadJob(jobId: string, billingSubjectId: string): Promise<ExportJobDownload> {
    const job = await this.getOwnedJob(jobId, billingSubjectId);
    if (!isExportJobDownloadable(job, this.dependencies.now())) {
      throw new AppError("EXPORT_JOB_NOT_DOWNLOADABLE", 409);
    }

    const followers: InstagramFollower[] = [];
    while (followers.length < job.uniqueRows) {
      const remaining = job.uniqueRows - followers.length;
      const chunk = await this.dependencies.store.getRows(
        job.id,
        followers.length,
        Math.min(this.dependencies.downloadRowChunkSize, remaining),
      );
      if (chunk.length === 0) throw new AppError("EXPORT_FAILED", 500);
      followers.push(...chunk);
    }

    if (followers.length !== job.uniqueRows) throw new AppError("EXPORT_FAILED", 500);
    return {
      job,
      csv: generateFollowersCsv(followers),
      filename: `${job.instagramHandle}-followers.csv`,
    };
  }
}

export function createExportJobService(
  dependencies: Partial<ExportJobServiceDependencies> = {},
): ExportJobService {
  return new ExportJobService({
    store: dependencies.store ?? getExportJobStore(),
    fetchFollowerPage: dependencies.fetchFollowerPage ?? fetchInstagramFollowerPage,
    getApiKey: dependencies.getApiKey ?? (() => getServerConfig().apiKey),
    now: dependencies.now ?? Date.now,
    pagesPerBatch: dependencies.pagesPerBatch ?? EXPORT_JOB_PAGES_PER_BATCH,
    batchTimeBudgetMs:
      dependencies.batchTimeBudgetMs ?? EXPORT_JOB_BATCH_TIME_BUDGET_MS,
    downloadRowChunkSize: dependencies.downloadRowChunkSize ?? DOWNLOAD_ROW_CHUNK_SIZE,
  });
}
