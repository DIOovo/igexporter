import { NextRequest, NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { parseRecoveryEmail, startBillingRecovery } from "@/lib/billing/recovery";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { siteUrl } from "@/lib/site";
import { createRecoveryAuthClient } from "@/lib/supabase/recovery-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CALLBACK_URL = new URL("/api/billing/recovery/callback", siteUrl).toString();
const GENERIC_RESPONSE = { ok: true } as const;

export async function POST(request: NextRequest) {
  const response = NextResponse.json(GENERIC_RESPONSE, { headers: NO_STORE_HEADERS });

  try {
    const store = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, store);
    const billingCookie = billingCookieHeader(identity);
    if (billingCookie) response.headers.append("Set-Cookie", billingCookie);

    const body: unknown = await request.json();
    const record = typeof body === "object" && body !== null ? body as Record<string, unknown> : null;
    const hasOnlyEmail = record && Object.keys(record).every((key) => key === "email");
    const email = hasOnlyEmail ? parseRecoveryEmail(record.email) : null;
    if (!email) return response;

    const auth = createRecoveryAuthClient(request, response);
    // Supabase Auth enforces its passwordless per-address and endpoint/IP limits.
    await startBillingRecovery(email, CALLBACK_URL, auth.auth);
  } catch {
    // Deliberately generic: configuration, validation, existence and provider
    // failures must not become an email/customer enumeration oracle.
  }

  return response;
}
