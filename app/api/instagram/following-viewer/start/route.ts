import { randomUUID } from "node:crypto";
import { reportAction } from "@/lib/pvuv/server";
import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { getFollowingViewerService } from "@/lib/following-viewer/runtime";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = await request.json() as { handle?: unknown };
    const handle = normalizeInstagramHandle(body.handle);
    const billing = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, billing);
    const result = await getFollowingViewerService().start(handle, identity.subjectId);
    if (result.rowsUnlocked > 0) await reportAction(request, "following_viewer_result", randomUUID(), identity.subjectId);
    const response = NextResponse.json(result, { headers: NO_STORE_HEADERS });
    const cookie = billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    const normalized = error instanceof InvalidInstagramHandleError
      ? new AppError("INVALID_USERNAME", 400, { cause: error })
      : error;
    const response = toErrorResponse(normalized);
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
  }
}
