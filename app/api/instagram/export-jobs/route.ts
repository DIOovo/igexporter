import { reportAction } from "@/lib/pvuv/server";
import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { ESTIMATED_FOLLOWERS_PAGE_SIZE, EXPORT_JOB_MAX_TOTAL_PAGES, getExportIpHmacSecret, getTurnstileSecretKey } from "@/lib/config";
import {
  ActiveExportJobExistsError,
  DailyExportLimitReachedError,
  getExportJobStore,
} from "@/lib/export-jobs/store";
import { toPublicExportJob } from "@/lib/export-jobs/types";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { hashExportClientIp, resolveExportClientIp, secondsUntilNextUtcDay } from "@/lib/security/export-ip-limit";
import { TURNSTILE_EXPORT_ACTION, verifyTurnstileToken } from "@/lib/security/turnstile";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function normalizeError(error: unknown): unknown {
  if (error instanceof InvalidInstagramHandleError) {
    return new AppError("INVALID_USERNAME", 400, { cause: error });
  }
  if (error instanceof BillingConfigurationError) {
    return new AppError("CONFIGURATION_ERROR", 503, { cause: error });
  }
  if (error instanceof DailyExportLimitReachedError) {
    return new AppError("DAILY_EXPORT_LIMIT_REACHED", 429, {
      cause: error,
      retryAfter: secondsUntilNextUtcDay(),
    });
  }
  if (error instanceof ActiveExportJobExistsError) {
    return new AppError("ACTIVE_EXPORT_JOB_EXISTS", 409, { cause: error });
  }
  return error;
}

export async function POST(request: Request) {
  let identity: BillingIdentity | undefined;

  try {
    const body: unknown = await request.json();
    const rawHandle = typeof body === "object" && body !== null && "handle" in body
      ? (body as { handle: unknown }).handle
      : undefined;
    const turnstileToken = typeof body === "object" && body !== null && "turnstileToken" in body
      ? (body as { turnstileToken: unknown }).turnstileToken
      : undefined;

    const handle = normalizeInstagramHandle(rawHandle);

    // Turnstile must fail closed before any billing identity or job is created.
    await verifyTurnstileToken(turnstileToken, getTurnstileSecretKey(), {
      expectedAction: TURNSTILE_EXPORT_ACTION,
    });

    const clientIp = resolveExportClientIp(request);
    const ipHash = hashExportClientIp(clientIp, getExportIpHmacSecret());

    const store = getBillingStore();
    const billingIdentity = await getOrCreateBillingIdentity(request, store);
    identity = billingIdentity;

    const jobs = getExportJobStore();
    const input = {
      billingSubjectId: identity.subjectId,
      ipHash,
      instagramHandle: handle,
      requestedRows: EXPORT_JOB_MAX_TOTAL_PAGES * ESTIMATED_FOLLOWERS_PAGE_SIZE,
      maxTotalPages: EXPORT_JOB_MAX_TOTAL_PAGES,
    };
    const job = await jobs.createJob(input).catch(async (error: unknown) => {
      if (!(error instanceof AppError) || error.code !== "ALLOWANCE_EXHAUSTED"
        || process.env.SECOND_EXPORT_TRIAL_ENABLED !== "true") throw error;

      const variant = await store.claimSecondExportTrial(billingIdentity.cookieSubjectId).catch(() => "ineligible");
      if (variant !== "bonus" && variant !== "control") throw error;
      const experiment = "second_export_trial_v1";
      await reportAction(request, "exposure", `${experiment}:${input.billingSubjectId}`, input.billingSubjectId, {
        experiment,
        variant,
      });
      if (variant === "control") throw error;
      return jobs.createJob(input);
    });

    await reportAction(request, "export_created", job.id, identity.subjectId);
    const response = NextResponse.json(toPublicExportJob(job), {
      status: 201,
      headers: NO_STORE_HEADERS,
    });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  } catch (error) {
    const result = toErrorResponse(normalizeError(error));
    const response = NextResponse.json(result.body, {
      status: result.status,
      headers: { ...NO_STORE_HEADERS, ...result.headers },
    });
    if (identity) {
      const setCookie = billingCookieHeader(identity);
      if (setCookie) response.headers.append("Set-Cookie", setCookie);
    }
    return response;
  }
}

export async function GET(request: Request) {
  let identity: BillingIdentity | undefined;

  try {
    const store = getBillingStore();
    identity = await getOrCreateBillingIdentity(request, store);
    const jobs = await getExportJobStore().listJobs(identity.subjectId);

    const response = NextResponse.json({ jobs: jobs.map(toPublicExportJob) }, {
      headers: NO_STORE_HEADERS,
    });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  } catch (error) {
    const result = toErrorResponse(normalizeError(error));
    const response = NextResponse.json(result.body, {
      status: result.status,
      headers: { ...NO_STORE_HEADERS, ...result.headers },
    });
    if (identity) {
      const setCookie = billingCookieHeader(identity);
      if (setCookie) response.headers.append("Set-Cookie", setCookie);
    }
    return response;
  }
}
