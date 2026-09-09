import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const store = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, store);
    const status = await store.getStatus(identity.subjectId);
    const response = NextResponse.json(status, { headers: NO_STORE_HEADERS });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  } catch (error) {
    console.error("[billing-status]", error instanceof Error
      ? { name: error.name, message: error.message }
      : { message: String(error) });

    const code = error instanceof BillingConfigurationError
      ? "BILLING_NOT_CONFIGURED"
      : "BILLING_STATUS_UNAVAILABLE";
    return NextResponse.json({ error: { code } }, { status: 503, headers: NO_STORE_HEADERS });
  }
}
