import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { createExportJobService } from "@/lib/export-jobs/service";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeError(error: unknown): unknown {
  if (error instanceof BillingConfigurationError) {
    return new AppError("CONFIGURATION_ERROR", 503, { cause: error });
  }
  return error;
}

function withIdentityCookie(response: NextResponse, identity: BillingIdentity | undefined): NextResponse {
  if (identity) {
    const setCookie = billingCookieHeader(identity);
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
  }
  return response;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  let identity: BillingIdentity | undefined;

  try {
    const { jobId } = await params;
    const rawOffset = new URL(request.url).searchParams.get("offset");
    const offset = rawOffset === null ? null : Number(rawOffset);
    if (rawOffset !== null && (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset))) {
      return NextResponse.json(
        { error: { code: "INVALID_OFFSET", message: "The list offset must be a non-negative integer." } },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    identity = await getOrCreateBillingIdentity(request, getBillingStore());
    const service = createExportJobService();
    const body = offset === null
      ? { rows: await service.previewJob(jobId, identity.subjectId) }
      : await service.getFollowerListPage(jobId, identity.subjectId, offset);
    return withIdentityCookie(NextResponse.json(body, { headers: NO_STORE_HEADERS }), identity);
  } catch (error) {
    const result = toErrorResponse(normalizeError(error));
    return withIdentityCookie(
      NextResponse.json(result.body, {
        status: result.status,
        headers: { ...NO_STORE_HEADERS, ...result.headers },
      }),
      identity,
    );
  }
}
