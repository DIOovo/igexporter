import { NextResponse } from "next/server";

import { getServerConfig } from "@/lib/config";
import { getFreeExportEnabled } from "@/lib/free-export";
import { getBillingStore } from "@/lib/billing/store";
import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { InvalidInstagramHandleError } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let identity: BillingIdentity | undefined;
  try {
    const body: unknown = await request.json();
    const handle = typeof body === "object" && body !== null && "handle" in body
      ? (body as { handle: unknown }).handle
      : undefined;
    if (!await getFreeExportEnabled()) {
      const billing = getBillingStore();
      identity = await getOrCreateBillingIdentity(request, billing);
      const status = await billing.getStatus(identity.subjectId);
      if (status.remainingRows <= 0) throw new AppError("ALLOWANCE_EXHAUSTED", 403);
    }
    const { apiKey, maxPages } = getServerConfig();
    const result = await fetchInstagramProfile(handle, apiKey, maxPages);
    const response = NextResponse.json(result, { headers: NO_STORE_HEADERS });
    const cookie = identity && billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    const normalizedError = error instanceof InvalidInstagramHandleError
      ? new AppError("INVALID_USERNAME", 400, { cause: error })
      : error;
    const response = toErrorResponse(normalizedError);
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
  }
}
