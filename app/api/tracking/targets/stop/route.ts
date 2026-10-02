import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";
import { getTrackingStore } from "@/lib/tracking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const handle = normalizeInstagramHandle(
      typeof body === "object" && body !== null && "handle" in body ? (body as { handle: unknown }).handle : undefined,
    );
    const identity = await getOrCreateBillingIdentity(request, getBillingStore());
    const stopped = await getTrackingStore().stopByHandle(identity.subjectId, handle);
    if (!stopped) throw new AppError("ACCOUNT_NOT_FOUND", 404);
    const response = NextResponse.json({ stopped: true }, { headers: NO_STORE_HEADERS });
    const cookie = billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    const result = toErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { ...NO_STORE_HEADERS, ...result.headers } });
  }
}
