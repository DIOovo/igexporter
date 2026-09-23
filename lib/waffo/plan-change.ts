import "server-only";

import { ChangeTiming, type CheckoutSessionResult, type CreatePlanChangeSessionParams, type RequestOptions } from "@waffo/pancake-ts";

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
