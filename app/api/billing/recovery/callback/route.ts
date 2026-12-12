import { NextRequest, NextResponse } from "next/server";

import {
  billingCookieHeader,
  billingSubjectCookieHeader,
  getOrCreateBillingIdentity,
} from "@/lib/billing/identity";
import { completeBillingRecovery, establishRecoverySession } from "@/lib/billing/recovery";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { siteUrl } from "@/lib/site";
import { createRecoveryAuthClient } from "@/lib/supabase/recovery-auth";
import { weeklyTrackingConfigured } from "@/lib/unfollower-tracker/weekly-config";
import { createWeeklyTrackingStore } from "@/lib/unfollower-tracker/weekly-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESULT_URL = new URL("/payment/recovery?status=complete", siteUrl);

export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(RESULT_URL, 303);
  for (const [name, value] of Object.entries(NO_STORE_HEADERS)) response.headers.set(name, value);

  try {
    const auth = createRecoveryAuthClient(request, response);
    const established = await establishRecoverySession(auth.auth, {
      code: request.nextUrl.searchParams.get("code"),
      flowId: request.nextUrl.searchParams.get("sb_flow_id"),
    });
    if (!established) return response;

    const store = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, store);
    const currentCookie = billingCookieHeader(identity);
    if (currentCookie) response.headers.append("Set-Cookie", currentCookie);

    const canonicalSubjectId = await completeBillingRecovery({
      auth: auth.auth,
      store,
      subjectId: identity.subjectId,
      onVerified: weeklyTrackingConfigured()
        ? async (subjectId, authUserId) => createWeeklyTrackingStore().rememberVerifiedRecipient(subjectId, authUserId)
        : undefined,
    });
    if (canonicalSubjectId) {
      response.headers.append("Set-Cookie", billingSubjectCookieHeader(canonicalSubjectId));
    }
  } catch {
    // Tokens, emails, HMACs and provider errors are intentionally never logged.
  }

  return response;
}
