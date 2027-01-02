import "server-only";

import { ChangeTiming, type CheckoutSessionResult, type CreatePlanChangeSessionParams, type RequestOptions } from "@waffo/pancake-ts";

import { BUNDLE_ANNUAL_PLAN, BUNDLE_PRO_PLAN } from "@/lib/pricing";
import { createWaffoClient } from "@/lib/waffo/client";
import { getWaffoProductId, getWaffoRuntimeEnvironment, getWaffoSuccessUrl } from "@/lib/waffo/config";

export interface PlanChangeClient {
  checkout: {
    createPlanChangeSession(params: CreatePlanChangeSessionParams, options?: RequestOptions): Promise<CheckoutSessionResult>;
  };
}

export async function createProPlanChangeSession(
  originOrderId: string,
  checkoutReference: string,
  options: { client?: PlanChangeClient; environment?: Readonly<Record<string, string | undefined>> } = {},
): Promise<CheckoutSessionResult> {
  const environment = options.environment ?? process.env;
  const runtimeEnvironment = getWaffoRuntimeEnvironment(environment);
  const productId = getWaffoProductId("pro_49", environment);
  const successUrl = getWaffoSuccessUrl(runtimeEnvironment, environment);
  const client = options.client ?? createWaffoClient();
  return client.checkout.createPlanChangeSession({
    originOrderId,
    productId,
    currency: "USD",
    changeTiming: ChangeTiming.Immediate,
    ...(successUrl ? { successUrl } : {}),
    orderMerchantExternalId: checkoutReference,
    metadata: {
      checkoutRef: checkoutReference,
      integration: "igfollowerexporter",
      environment: runtimeEnvironment,
      sourcePlan: "subscription",
      targetPlan: "pro_49",
      plan: "pro_49",
      productId,
    },
  }, { idempotencyKey: `plan-change-${checkoutReference}` });
}

export async function createAnnualPlanChangeSession(
  originOrderId: string,
  checkoutReference: string,
  options: { client?: PlanChangeClient; environment?: Readonly<Record<string, string | undefined>> } = {},
): Promise<CheckoutSessionResult> {
  const environment = options.environment ?? process.env;
  const mode = getWaffoRuntimeEnvironment(environment);
  const productId = getWaffoProductId(BUNDLE_ANNUAL_PLAN, environment);
  const paymentReturn = getWaffoSuccessUrl(mode, environment);
  const successUrl = paymentReturn ? new URL("/pricing#export-pack-pro_bundle", paymentReturn).href : undefined;
  return (options.client ?? createWaffoClient()).checkout.createPlanChangeSession({
    originOrderId,
    productId,
    currency: "USD",
    changeTiming: ChangeTiming.NextPeriod,
    ...(successUrl ? { successUrl } : {}),
    orderMerchantExternalId: checkoutReference,
    metadata: {
      checkoutRef: checkoutReference,
      integration: "igfollowerexporter",
      environment: mode,
      sourcePlan: BUNDLE_PRO_PLAN,
      plan: BUNDLE_ANNUAL_PLAN,
      productId,
    },
  }, { idempotencyKey: `plan-change-${checkoutReference}` });
}
