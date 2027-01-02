import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import {
  AmbiguousSubscriptionError,
  BillingConfigurationError,
  getBillingStore,
  NoActiveSubscriptionError,
} from "@/lib/billing/store";
import { BUNDLE_ANNUAL_PLAN, isBundlePlan } from "@/lib/pricing";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import {
  cancelWaffoSubscription,
  WaffoCancellationError,
} from "@/lib/waffo/cancel-subscription";
import { WaffoConfigurationError } from "@/lib/waffo/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

async function hasUnexpectedRequestFields(request: Request): Promise<boolean> {
  const rawBody = await request.text();
  if (!rawBody.trim()) return false;

  try {
    const body: unknown = JSON.parse(rawBody);
    return !body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).length > 0;
  } catch {
    return true;
  }
}

export async function POST(request: Request) {
  if (await hasUnexpectedRequestFields(request)) {
    return response({ error: { code: "INVALID_REQUEST" } }, 400);
  }

  try {
    const store = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, store);
    const subscription = await store.findCancellableWaffoSubscription(identity.subjectId);
    const cancellation = await cancelWaffoSubscription(subscription.providerSubscriptionId);

    if (isBundlePlan(subscription.productKey)) {
      await store.syncBundleSubscription({
        providerSubscriptionId: subscription.providerSubscriptionId,
        subjectId: identity.subjectId,
        status: cancellation.status,
        periodStart: null,
        periodEnd: null,
        eventAt: new Date().toISOString(),
        grantExport: false,
        ...(subscription.productKey === BUNDLE_ANNUAL_PLAN ? { annual: true } : {}),
      });
    } else {
      await store.syncSubscription({
        providerSubscriptionId: subscription.providerSubscriptionId,
        subjectId: identity.subjectId,
        productKey: subscription.productKey,
        status: cancellation.status,
        periodStart: null,
        periodEnd: subscription.currentPeriodEnd,
      });
    }

    const result = response({
      ok: true,
      subscriptionStatus: cancellation.status,
      billingPeriodEnd: subscription.currentPeriodEnd,
    });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) result.headers.append("Set-Cookie", setCookie);
    return result;
  } catch (error) {
    if (error instanceof NoActiveSubscriptionError) {
      return response({ error: { code: "NO_ACTIVE_SUBSCRIPTION" } }, 404);
    }
    if (error instanceof AmbiguousSubscriptionError) {
      return response({ error: { code: "AMBIGUOUS_SUBSCRIPTION" } }, 409);
    }
    if (error instanceof BillingConfigurationError || error instanceof WaffoConfigurationError) {
      return response({ error: { code: "SUBSCRIPTION_CANCELLATION_NOT_CONFIGURED" } }, 503);
    }
    if (error instanceof WaffoCancellationError) {
      return response({ error: { code: "SUBSCRIPTION_CANCELLATION_FAILED" } }, 502);
    }

    console.error("Waffo subscription cancellation failed", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return response({ error: { code: "SUBSCRIPTION_CANCELLATION_FAILED" } }, 502);
  }
}
