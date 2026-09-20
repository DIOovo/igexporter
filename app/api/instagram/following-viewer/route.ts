import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { getFollowingViewerService } from "@/lib/following-viewer/runtime";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const handle = normalizeInstagramHandle(url.searchParams.get("handle"));
    const offset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10);
    const limit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const billing = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, billing);
    const result = await getFollowingViewerService().read(
      handle,
      identity.subjectId,
      Number.isFinite(offset) ? offset : 0,
      Number.isFinite(limit) ? limit : 50,
    );
    const response = NextResponse.json(result, { headers: NO_STORE_HEADERS });
    const cookie = billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    const response = toErrorResponse(error);
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
  }
}
