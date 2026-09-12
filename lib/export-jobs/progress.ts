import type { ExportJobStatus, PublicExportJob } from "@/lib/export-jobs/types";

const TERMINAL_STATUSES: ReadonlySet<ExportJobStatus> = new Set([
  "completed",
  "partial",
  "failed",
  "canceled",
  "expired",
]);

const DOWNLOADABLE_STATUSES: ReadonlySet<ExportJobStatus> = new Set([
  "completed",
  "partial",
]);

export interface ExportProgress {
  /** Rows actually exported and persisted so far. */
  currentRows: number;
  /** Reserved row allowance the job was created with (not a follower total). */
  targetRows: number;
  /** Progress 0–100 based on reserved allowance, capped at 100. */
  percentage: number;
  /** True once the job can no longer be continued. */
  isTerminal: boolean;
  /** True only while the job is safe to continue (status "ready"), so "running"
   *  is treated as in-flight rather than continuable. */
  canContinue: boolean;
  /** True once the job is finalized with rows and its download is available. */
  canDownload: boolean;
}

/**
 * Derives UI-facing progress from a single browser-safe job projection. This
 * never guesses SocialCrawl's total follower count — the only denominator
 * available is `reservedRows`, the reserved allowance the job was created with.
 */
export function getExportProgress(job: PublicExportJob): ExportProgress {
  const currentRows = job.exportedRows;
  const targetRows = Math.max(0, job.reservedRows);
  const percentage = targetRows > 0
    ? Math.min(100, Math.round((currentRows / targetRows) * 100))
    : 0;

  const isTerminal = TERMINAL_STATUSES.has(job.status);
  const canContinue = job.status === "ready";
  const canDownload =
    DOWNLOADABLE_STATUSES.has(job.status)
    && job.downloadReady
    && job.exportedRows > 0;

  return { currentRows, targetRows, percentage, isTerminal, canContinue, canDownload };
}