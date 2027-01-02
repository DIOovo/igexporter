import { checkoutAnalytics, reportAction } from "@/lib/pvuv/server";
import { NextResponse } from "next/server";
import { WaffoPancakeError } from "@waffo/pancake-ts";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, BundleCheckoutConflict, getBillingStore } from "@/lib/billing/store";
import { BUNDLE_ANNUAL_PLAN, BUNDLE_PRO_PLAN, isTrackingPaidPlan } from "@/lib/pricing";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { createWaffoCheckout } from "@/lib/waffo/checkout";
import { createAnnualPlanChangeSession } from "@/lib/waffo/plan-change";
import {
  getWaffoRuntimeEnvironment,
  isAnnualMembershipEnabled,
  isBundleCheckoutEnabled,
  isWaffoPlan,
  WaffoConfigurationError,
  WaffoPlanUnavailableError,
} from "@/lib/waffo/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(
  code: string,
  status: number,
  developmentDiagnostic?: Record<string, unknown>,
) {
  return NextResponse.json(
    {
      error: {
        code,
        ...(process.env.NODE_ENV === "development" && developmentDiagnostic
          ? { diagnostic: developmentDiagnostic }
          : {}),
      },
    },
    { status, headers: NO_STORE_HEADERS },
  );
}

function getCheckoutDiagnostic(error: unknown): Record<string, unknown> {
  if (error instanceof WaffoPancakeError) {
    return {
      errors: error.errors.map(({ layer, message }) => ({ layer, message })),
      status: error.status,
    };
  }

  return {
    errorType: error instanceof Error ? error.name : "UnknownError",
  };
}

export async function POST(request: Request) {
  let body: unknown;
  let checkoutReference: string | undefined;
  let billingStore: ReturnType<typeof getBillingStore> | undefined;
  let billingIdentity: BillingIdentity | undefined;

  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", 400);
  }

  const requestedPlan = typeof body === "object" && body !== null && "plan" in body
    ? (body as { plan: unknown }).plan
    : undefined;

  const bundleEnabled = isBundleCheckoutEnabled();
  if (!isWaffoPlan(requestedPlan)
    || (requestedPlan === BUNDLE_PRO_PLAN && !bundleEnabled)
    || (requestedPlan === BUNDLE_ANNUAL_PLAN && !isAnnualMembershipEnabled())
    || (bundleEnabled && (requestedPlan === "subscription" || isTrackingPaidPlan(requestedPlan)))) {
    return errorResponse("INVALID_PLAN", 400);
  }
  // The existing $49 upgrade buttons continue to open the current $49 product.
  const plan = bundleEnabled && requestedPlan === "pro_49" ? BUNDLE_PRO_PLAN : requestedPlan;

  try {
    billingStore = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, billingStore);
    billingIdentity = identity;
    const runtimeEnvironment = getWaffoRuntimeEnvironment();
    const annualCheckout = plan === BUNDLE_ANNUAL_PLAN
      ? await billingStore.createAnnualMembershipCheckout(identity.subjectId, runtimeEnvironment)
      : null;
    checkoutReference = annualCheckout?.id
      ?? await billingStore.createCheckoutReference(identity.subjectId, plan, runtimeEnvironment);
    const checkout = annualCheckout?.originOrderId
      ? await createAnnualPlanChangeSession(annualCheckout.originOrderId, checkoutReference)
      : await createWaffoCheckout(plan, checkoutReference, { analyticsMetadata: checkoutAnalytics(request) });
    await billingStore.attachCheckoutSession(checkoutReference, checkout.sessionId, checkout.expiresAt);
    const checkoutUrl = new URL(checkout.checkoutUrl);

    if (checkoutUrl.protocol !== "https:") {
      throw new Error("Waffo returned a non-HTTPS checkout URL.");
    }
    if (annualCheckout?.originOrderId && runtimeEnvironment === "test") {
      checkoutUrl.searchParams.set("test", "true");
    }

    await reportAction(request, "checkout_created", checkoutReference, identity.subjectId, { plan });
    const response = NextResponse.json(
      {
        checkoutUrl: checkoutUrl.toString(),
        expiresAt: checkout.expiresAt,
      },
      { headers: NO_STORE_HEADERS },
    );
    const setCookie = billingCookieHeader(identity);
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  } catch (error) {
    if (checkoutReference && billingStore) {
      try {
        await billingStore.markCheckoutStatus(checkoutReference, "failed");
      } catch {
        console.error("Waffo checkout failure state could not be persisted");
      }
    }
    let response: NextResponse;
    if (error instanceof WaffoConfigurationError || error instanceof BillingConfigurationError) {
      response = errorResponse("PAYMENT_NOT_CONFIGURED", 503);
    } else if (error instanceof BundleCheckoutConflict) {
      response = errorResponse(error.code, 409);
    } else if (error instanceof WaffoPlanUnavailableError) {
      response = errorResponse("INVALID_PLAN", 400);
    } else {
      const diagnostic = getCheckoutDiagnostic(error);
      console.error("Waffo checkout creation failed", diagnostic);
      response = errorResponse("CHECKOUT_CREATION_FAILED", 502, diagnostic);
    }
    if (billingIdentity) {
      const setCookie = billingCookieHeader(billingIdentity);
      if (setCookie) response.headers.append("Set-Cookie", setCookie);
    }
    return response;
  }
}
