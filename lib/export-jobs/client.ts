import type { AppErrorCode } from "@/types/instagram";
import {
  ExportJobApiError,
  type CreateExportJobInput,
  type PublicExportJob,
} from "@/lib/export-jobs/client-types";

const EXPORT_JOBS_BASE_PATH = "/api/instagram/export-jobs";

/**
 * Stateless, same-origin client for the resumable export API. Requests stay on
 * this application's origin so cookies are sent automatically; neither a cursor
 * nor a billing/usage identifier is ever accepted or forwarded. There is no
 * retry, no continue loop, and no fallback to the legacy sync export endpoint.
 */

interface WireError {
  error?: {
    code?: string;
    message?: string;
    retryAfter?: number;
  };
}

export interface ExportJobRequestOptions {
  signal?: AbortSignal;
}

async function toApiError(response: Response): Promise<ExportJobApiError> {
  let code: AppErrorCode = "EXPORT_FAILED";
  let message = `Request failed with status ${response.status}`;
  let retryAfter: number | undefined;

  try {
    const body = (await response.json()) as WireError;
    if (body.error?.code) code = body.error.code as AppErrorCode;
    if (body.error?.message) message = body.error.message;
    if (typeof body.error?.retryAfter === "number") retryAfter = body.error.retryAfter;
  } catch {
    // Non-JSON body (e.g. a reverse-proxy error page): keep the safe fallback.
  }

  return new ExportJobApiError(code, response.status, message, retryAfter);
}

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  if (!response.ok) throw await toApiError(response);
  return (await response.json()) as T;
}

export function getExportDownloadUrl(jobId: string): string {
  return `${EXPORT_JOBS_BASE_PATH}/${encodeURIComponent(jobId)}/download`;
}

export function createExportJob(
  input: CreateExportJobInput,
  options: ExportJobRequestOptions = {},
): Promise<PublicExportJob> {
  return requestJson<PublicExportJob>(EXPORT_JOBS_BASE_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handle: input.handle, turnstileToken: input.turnstileToken }),
    signal: options.signal,
  });
}

export function getExportJob(
  jobId: string,
  options: ExportJobRequestOptions = {},
): Promise<PublicExportJob> {
  return requestJson<PublicExportJob>(`${EXPORT_JOBS_BASE_PATH}/${encodeURIComponent(jobId)}`, {
    signal: options.signal,
  });
}

export function continueExportJob(
  jobId: string,
  options: ExportJobRequestOptions = {},
): Promise<PublicExportJob> {
  return requestJson<PublicExportJob>(
    `${EXPORT_JOBS_BASE_PATH}/${encodeURIComponent(jobId)}/continue`,
    { method: "POST", signal: options.signal },
  );
}

export function cancelExportJob(
  jobId: string,
  options: ExportJobRequestOptions = {},
): Promise<PublicExportJob> {
  return requestJson<PublicExportJob>(
    `${EXPORT_JOBS_BASE_PATH}/${encodeURIComponent(jobId)}`,
    { method: "DELETE", signal: options.signal },
  );
}
