import "server-only";

import type {
  AnonymousCheckoutParams,
  CheckoutSessionResult,
  RequestOptions,
} from "@waffo/pancake-ts";
import { ONE_TIME_EXPIRY_POLICY } from "@/lib/billing/one-time-expiry";

import { createWaffoClient } from "@/lib/waffo/client";
import {
  assertWaffoPlanAvailable,
  getWaffoCheckoutCurrency,
  getWaffoProductId,
  getWaffoRuntimeEnvironment,
  getWaffoSuccessUrl,
  type WaffoPlan,
} from "@/lib/waffo/config";

export interface CheckoutClient {
  checkout: {
    anonymous: {
      create(params: AnonymousCheckoutParams, options?: RequestOptions): Promise<CheckoutSessionResult>;
    };
  };
}

export async function createWaffoCheckout(
  plan: WaffoPlan,
  checkoutReference: string,
  options: {
    client?: CheckoutClient;
    analyticsMetadata?: Record<string, string>;
    environment?: Readonly<Record<string, string | undefined>>;
  } = {},
): Promise<CheckoutSessionResult> {
  const environment = options.environment ?? process.env;
  const runtimeEnvironment = getWaffoRuntimeEnvironment(environment);
  assertWaffoPlanAvailable(plan, runtimeEnvironment);
  const productId = getWaffoProductId(plan, environment);
  const successUrl = getWaffoSuccessUrl(runtimeEnvironment, environment);
  const client = options.client ?? createWaffoClient();

  return client.checkout.anonymous.create({
    productId,
    currency: getWaffoCheckoutCurrency(plan),
    ...(successUrl ? { successUrl } : {}),
    orderMerchantExternalId: checkoutReference,
    metadata: {
      ...options.analyticsMetadata,
      checkoutRef: checkoutReference,
      environment: runtimeEnvironment,
      integration: "igfollowerexporter",
      plan,
      productId,
      ...(plan === "starter" || plan === "scale" || plan === "scale_pack"
        ? { oneTimeExpiryPolicy: ONE_TIME_EXPIRY_POLICY }
        : {}),
    },
  }, { idempotencyKey: `checkout-${checkoutReference}` });
}
