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
}

interface RequestDependencies {
  fetchImpl?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

      console.log("SocialCrawl http-response", {
        status: response.status,
        ok: response.ok,
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }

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
      console.error("SocialCrawl fetch-error", {
        attempt,
        errorName: error instanceof Error ? error.name : typeof error,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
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
