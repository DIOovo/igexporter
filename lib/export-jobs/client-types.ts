import type { ErrorResponse, AppErrorCode } from "@/types/instagram";
import type { ExportJobStatus, PublicExportJob } from "@/lib/export-jobs/types";

/**
 * Browser-safe types for the resumable export API (`/api/instagram/export-jobs*`).
 *
 * `PublicExportJob` (see `@/lib/export-jobs/types`) is the single source of
 * truth for which fields cross the browser boundary. Never add server-only
 * fields — `billingSubjectId`, `usageId`, `instagramHandle`, `nextCursor`,
 * `leaseToken`, `maxTotalPages`, or internal storage columns — to these types.
 */

export type { ExportJobStatus, PublicExportJob };

/** POST /api/instagram/export-jobs request body. Only a handle (no leading `@`)
 *  and a fresh Turnstile token are accepted; no billing identity, usage id, or
 *  cursor is ever sent by the client. */
export interface CreateExportJobInput {
  handle: string;
  turnstileToken: string;
}

/** Non-2xx error body returned by every `/api/instagram/export-jobs*` endpoint. */
export type ExportJobApiErrorBody = ErrorResponse;

/** Typed error thrown by the browser client for any non-2xx API response. */
export class ExportJobApiError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly retryAfter?: number;

  constructor(code: AppErrorCode, status: number, message: string, retryAfter?: number) {
    super(message);
    this.name = "ExportJobApiError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}