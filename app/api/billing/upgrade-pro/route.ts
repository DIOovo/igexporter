import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { AmbiguousSubscriptionError, BillingConfigurationError, getBillingStore, NoActiveSubscriptionError } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { getWaffoRuntimeEnvironment, WaffoConfigurationError } from "@/lib/waffo/config";
import { createProPlanChangeSession } from "@/lib/waffo/plan-change";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return response({ error: { code: "INVALID_REQUEST" } }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length > 0) {
    return response({ error: { code: "INVALID_REQUEST" } }, 400);
  }

  try {
    const store = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, store);
    const subscription = await store.findActiveLegacyWaffoSubscription(identity.subjectId);
    if (!subscription.currentPeriodStart || !subscription.currentPeriodEnd) {
      return response({ error: { code: "LEGACY_PERIOD_UNAVAILABLE" } }, 409);
    }
    const reference = await store.createProPlanChangeReference(
      identity.subjectId, subscription.providerSubscriptionId, getWaffoRuntimeEnvironment(),
      subscription.currentPeriodStart, subscription.currentPeriodEnd,
    );
    const session = await createProPlanChangeSession(subscription.providerSubscriptionId, reference);
    await store.attachCheckoutSession(reference, session.sessionId, session.expiresAt);
    const checkoutUrl = new URL(session.checkoutUrl);
    if (checkoutUrl.protocol !== "https:") throw new Error("Invalid plan-change URL.");
    const result = response({ checkoutUrl: checkoutUrl.toString(), expiresAt: session.expiresAt });
    const cookie = billingCookieHeader(identity);
    if (cookie) result.headers.append("Set-Cookie", cookie);
    return result;
  } catch (error) {
    if (error instanceof NoActiveSubscriptionError) return response({ error: { code: "NO_LEGACY_SUBSCRIPTION" } }, 404);
    if (error instanceof AmbiguousSubscriptionError) return response({ error: { code: "AMBIGUOUS_SUBSCRIPTION" } }, 409);
    if (error instanceof BillingConfigurationError || error instanceof WaffoConfigurationError) {
      return response({ error: { code: "UPGRADE_NOT_CONFIGURED" } }, 503);
    }
    console.error("Waffo plan change could not be created", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return response({ error: { code: "UPGRADE_FAILED" } }, 502);
  }
}
