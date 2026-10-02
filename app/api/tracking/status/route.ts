import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { toErrorResponse } from "@/lib/socialcrawl/errors";
import { getTrackingStore } from "@/lib/tracking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const identity = await getOrCreateBillingIdentity(request, getBillingStore());
    const response = NextResponse.json(await getTrackingStore().getStatus(identity.subjectId), { headers: NO_STORE_HEADERS });
    const cookie = billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    const result = toErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { ...NO_STORE_HEADERS, ...result.headers } });
  }
}
