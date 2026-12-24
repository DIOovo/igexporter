import type { InstagramFollower } from "@/types/instagram";

export type ExportJobStatus =
  | "ready"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | "canceled"
  | "expired";

export type ExportJobTerminalStatus = Extract<
  ExportJobStatus,
  "completed" | "partial" | "failed"
>;

/** Server-only job state. Cursors and the target handle must never enter browser DTOs. */
export interface InternalExportJob {
  id: string;
  billingSubjectId: string;
  usageId: string;
  instagramHandle: string;
  status: ExportJobStatus;
  reservedRows: number;
  uniqueRows: number;
  providerRowsReceived: number;
  duplicateRowsDropped: number;
  quotaRowsSkipped: number;
  pagesFetched: number;
  creditsUsed: number;
  nextCursor: string | null;
  hasMore: boolean;
  maxTotalPages: number;
  stopReason: string | null;
  errorCode: string | null;
  leaseToken: string | null;
  leaseExpiresAt: string | null;
  activeExpiresAt: string;
  downloadExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

/** Browser-safe projection of an export job. Internal cursors, lease tokens,
 *  billing identities and usage identifiers are deliberately excluded so this
 *  shape can be returned to a browser without leaking server-only state. */
export interface PublicExportJob {
  diagnostics: {
    providerRowsReceived: number;
    uniqueRowsStored: number;
    duplicateRowsDropped: number;
    quotaRowsSkipped: number;
    pagesFetched: number;
    creditsUsed: number;
  };
  id: string;
  status: ExportJobStatus;
  reservedRows: number;
  exportedRows: number;
  pagesFetched: number;
  creditsUsed: number;
  hasMore: boolean;
  stopReason: string | null;
  downloadReady: boolean;
  activeExpiresAt: string;
  completedAt: string | null;
}

export type ExportJobRowInput = InstagramFollower;

export interface CreateExportJobInput {
  billingSubjectId: string;
  ipHash: string;
  instagramHandle: string;
  requestedRows: number;
  maxTotalPages?: number;
  activeTtlSeconds?: number;
}

export interface ClaimExportJobBatchInput {
  jobId: string;
  billingSubjectId: string;
  leaseSeconds?: number;
}

export interface ClaimedExportJobBatch {
  job: InternalExportJob;
  leaseToken: string;
}

export interface AppendExportJobPageInput {
  jobId: string;
  billingSubjectId: string;
  leaseToken: string;
  expectedPage: number;
  expectedCursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
  creditsUsed: number;
  rows: ExportJobRowInput[];
  reportedTotal?: number;
  coverageIncomplete?: boolean;
  activeTtlSeconds?: number;
}

export interface AppendExportJobPageResult {
  job: InternalExportJob;
  applied: boolean;
}

export interface FinalizeExportJobInput {
  jobId: string;
  billingSubjectId: string;
  status: ExportJobTerminalStatus;
  stopReason: string;
  errorCode?: string;
  downloadTtlSeconds?: number;
}

export function isExportJobDownloadable(job: InternalExportJob, now: number): boolean {
  return (job.status === "completed" || job.status === "partial")
    && job.uniqueRows > 0
    && job.downloadExpiresAt !== null
    && Date.parse(job.downloadExpiresAt) > now;
}

/**
 * Maps an internal export job to the browser-safe DTO. Keep this the single
 * place that decides which fields are allowed to cross the browser boundary,
 * so future routes never duplicate the projection logic.
 */
export function toPublicExportJob(job: InternalExportJob): PublicExportJob {
  return {
    diagnostics: {
      providerRowsReceived: job.providerRowsReceived,
      uniqueRowsStored: job.uniqueRows,
      duplicateRowsDropped: job.duplicateRowsDropped,
      quotaRowsSkipped: job.quotaRowsSkipped,
      pagesFetched: job.pagesFetched,
      creditsUsed: job.creditsUsed,
    },
    id: job.id,
    status: job.status,
    reservedRows: job.reservedRows,
    exportedRows: job.uniqueRows,
    pagesFetched: job.pagesFetched,
    creditsUsed: job.creditsUsed,
    hasMore: job.hasMore,
    stopReason: job.stopReason,
    downloadReady: isExportJobDownloadable(job, Date.now()),
    activeExpiresAt: job.activeExpiresAt,
    completedAt: job.completedAt,
  };
}
