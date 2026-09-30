import "server-only";

import {
  MAX_RETRIES,
  REQUEST_TIMEOUT_MS,
  SOCIALCRAWL_BASE_URL,
} from "@/lib/config";
import { AppError } from "@/lib/socialcrawl/errors";
import type { SocialCrawlEnvelope } from "@/types/socialcrawl";

interface RequestOptions {
  apiKey: string;
  deadline?: number;
  maxRetries?: number;
  requestTimeoutMs?: number;
  diagnostics?: SocialCrawlFollowerDiagnosticsContext;
}

interface RequestDependencies {
  fetchImpl?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
  diagnosticLogger?: (event: string, fields: SocialCrawlFollowerResponseLog) => void;
}

export interface SocialCrawlFollowerDiagnosticsContext {
  jobId?: string;
  handle: string;
  coverage: "full";
  cursorPresent: boolean;
}

interface SocialCrawlFollowerResponseLog {
  job_id: string | null;
  handle: string;
  coverage: "full";
  cursor_present: boolean;
  provider_request_id: string | null;
  http_status: number;
  cached: boolean | null;
  cache_status: string | null;
  cache_control: string | null;
  age: string | null;
  credits_used: number | null;
  provider_items_count: number | null;
  reported_page_size: number | null;
  pagination_has_more: boolean | null;
  next_cursor_present: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function logFollowerResponse(
  response: Response,
  payload: unknown,
  context: SocialCrawlFollowerDiagnosticsContext | undefined,
  logger: RequestDependencies["diagnosticLogger"],
): void {
  if (!context) return;

  const envelope = isRecord(payload) ? payload : undefined;
  const data = envelope && isRecord(envelope.data) ? envelope.data : undefined;
  const pagination = envelope && isRecord(envelope.pagination) ? envelope.pagination : undefined;
  const bodyRequestId = envelope?.request_id;
  const providerRequestId = typeof bodyRequestId === "string" && bodyRequestId.length > 0
    ? bodyRequestId
    : response.headers.get("x-request-id");
  const cacheStatus = response.headers.get("cf-cache-status")
    ?? response.headers.get("x-cache")
    ?? response.headers.get("cache-status");

  const fields: SocialCrawlFollowerResponseLog = {
    job_id: context.jobId ?? null,
    handle: context.handle,
    coverage: context.coverage,
    cursor_present: context.cursorPresent,
    provider_request_id: providerRequestId,
    http_status: response.status,
    cached: typeof envelope?.cached === "boolean" ? envelope.cached : null,
    cache_status: cacheStatus,
    cache_control: response.headers.get("cache-control"),
    age: response.headers.get("age"),
    credits_used: finiteNumber(envelope?.credits_used),
    provider_items_count: Array.isArray(data?.items) ? data.items.length : null,
    reported_page_size: finiteNumber(pagination?.page_size),
    pagination_has_more:
      typeof pagination?.has_more === "boolean" ? pagination.has_more : null,
    next_cursor_present:
      typeof pagination?.next_cursor === "string" && pagination.next_cursor.length > 0,
  };

  try {
    (logger ?? ((event, safeFields) => console.info(event, safeFields)))(
      "SocialCrawl followers response",
      fields,
    );
  } catch {
    // Diagnostics are best-effort and must never affect an export.
  }
}

function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds);
  }

  const date = Date.parse(value);
  if (!Number.isNaN(date)) {
    return Math.max(0, Math.ceil((date - now) / 1_000));
  }

  return undefined;
}

function mapHttpError(status: number, retryAfter?: number): AppError {
  if (status === 402) return new AppError("INSUFFICIENT_CREDITS", 503);
  if (status === 404) return new AppError("ACCOUNT_NOT_FOUND", 404);
  if (status === 429) return new AppError("RATE_LIMITED", 429, { retryAfter });
  if (status >= 500) return new AppError("UPSTREAM_UNAVAILABLE", 503);
  return new AppError("UPSTREAM_INVALID_RESPONSE", 502);
}

function getBackoffMs(attempt: number, retryAfter: number | undefined, random: () => number): number {
  if (retryAfter !== undefined) return retryAfter * 1_000;
  const exponential = 300 * 2 ** attempt;
  return exponential + Math.floor(random() * 150);
}

export async function socialCrawlRequest(
  path: string,
  options: RequestOptions,
  dependencies: RequestDependencies = {},
): Promise<SocialCrawlEnvelope> {
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const sleep = dependencies.sleep ?? ((milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const now = dependencies.now ?? Date.now;
  const random = dependencies.random ?? Math.random;
  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const url = new URL(`${SOCIALCRAWL_BASE_URL}${path}`);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (options.deadline !== undefined && now() >= options.deadline) {
      throw new AppError("UPSTREAM_UNAVAILABLE", 503);
    }

    const remaining = options.deadline === undefined
      ? requestTimeoutMs
      : Math.max(1, options.deadline - now());
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(requestTimeoutMs, remaining));

    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "x-api-key": options.apiKey,
        },
        cache: "no-store",
        signal: controller.signal,
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }

      logFollowerResponse(
        response,
        payload,
        options.diagnostics,
        dependencies.diagnosticLogger,
      );

      if (response.ok) {
        if (!isRecord(payload) || typeof payload.success !== "boolean") {
          throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
        }
        return payload as unknown as SocialCrawlEnvelope;
      }

      const retryAfter = parseRetryAfter(response.headers.get("retry-after"), now());
      const retryable = response.status === 429 || [500, 502, 503].includes(response.status);
      if (!retryable || attempt === maxRetries) {
        throw mapHttpError(response.status, retryAfter);
      }

      const waitMs = getBackoffMs(attempt, retryAfter, random);
      if (options.deadline !== undefined && now() + waitMs >= options.deadline) {
        throw mapHttpError(response.status, retryAfter);
      }
      await sleep(waitMs);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (attempt === maxRetries) {
        const code = error instanceof DOMException && error.name === "AbortError"
          ? "UPSTREAM_UNAVAILABLE"
          : "NETWORK_ERROR";
        throw new AppError(code, 503, { cause: error });
      }
      const waitMs = getBackoffMs(attempt, undefined, random);
      if (options.deadline !== undefined && now() + waitMs >= options.deadline) {
        throw new AppError("UPSTREAM_UNAVAILABLE", 503, { cause: error });
      }
      await sleep(waitMs);
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new AppError("UPSTREAM_UNAVAILABLE", 503);
}
