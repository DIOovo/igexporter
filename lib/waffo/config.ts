import "server-only";

import { Environment } from "@waffo/pancake-ts";

import { isPaidPlan, paidPlans, type PaidPlan } from "@/lib/pricing";
import { normalizeWaffoPrivateKey } from "@/lib/waffo/private-key";

export const WAFFO_TEST_PLAN = "test" as const;
export const WAFFO_PLANS = ["starter", "scale", "scale_pack", "subscription", "pro_49", WAFFO_TEST_PLAN] as const;

export type WaffoPlan = (typeof WAFFO_PLANS)[number];
export type WaffoRuntimeEnvironment = `${Environment}`;

type WaffoEnvironment = Readonly<Record<string, string | undefined>>;

const PRODUCT_ID_ENV_BY_PLAN: Record<WaffoPlan, string> = {
  starter: "WAFFO_PRODUCT_ID_19",
  scale: "WAFFO_PRODUCT_ID_39",
  scale_pack: "WAFFO_PRODUCT_ID_SCALE_149",
  subscription: "WAFFO_PRODUCT_ID_SUBSCRIPTION_29",
  pro_49: "WAFFO_PRODUCT_ID_PRO_49",
  test: "WAFFO_PRODUCT_ID_test",
};

const CURRENCY_BY_PLAN: Record<WaffoPlan, string> = {
  starter: "USD",
  scale: "USD",
  scale_pack: "USD",
  subscription: "USD",
  pro_49: "USD",
  test: "CNY",
};

export class WaffoConfigurationError extends Error {
  constructor() {
    super("Waffo checkout is not configured.");
    this.name = "WaffoConfigurationError";
  }
}

export class WaffoPlanUnavailableError extends Error {
  constructor() {
    super("The requested Waffo plan is unavailable in this environment.");
    this.name = "WaffoPlanUnavailableError";
  }
}

export function isWaffoPlan(value: unknown): value is WaffoPlan {
  return typeof value === "string" && WAFFO_PLANS.includes(value as WaffoPlan);
}

function requireSecret(value: string | undefined): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new WaffoConfigurationError();
  }
  return normalized;
}

function requireMerchantId(value: string | undefined): string {
  const merchantId = requireSecret(value);
  if (!merchantId.startsWith("MER_")) throw new WaffoConfigurationError();
  return merchantId;
}

function normalizePrivateKey(value: string | undefined): string {
  try {
    return normalizeWaffoPrivateKey(requireSecret(value));
  } catch {
    throw new WaffoConfigurationError();
  }
}

function assertDistinctScaleProducts(environment: WaffoEnvironment): void {
  const advancedId = environment.WAFFO_PRODUCT_ID_39?.trim();
  const scaleId = environment.WAFFO_PRODUCT_ID_SCALE_149?.trim();
  if (advancedId && scaleId && advancedId === scaleId) {
    throw new WaffoConfigurationError();
  }
}

function assertDistinctProProducts(environment: WaffoEnvironment): void {
  const legacyId = environment.WAFFO_PRODUCT_ID_SUBSCRIPTION_29?.trim();
  const newId = environment.WAFFO_PRODUCT_ID_PRO_49?.trim();
  if (legacyId && newId && legacyId === newId) throw new WaffoConfigurationError();
}

export function getWaffoRuntimeEnvironment(
  environment: WaffoEnvironment = process.env,
): WaffoRuntimeEnvironment {
  const value = environment.WAFFO_ENVIRONMENT?.trim().toLowerCase();
  if (value !== Environment.Test && value !== Environment.Prod) {
    throw new WaffoConfigurationError();
  }
  return value;
}

export function getWaffoConfig(
  environment: WaffoEnvironment = process.env,
) {
  return {
    merchantId: requireMerchantId(environment.WAFFO_MERCHANT_ID),
    privateKey: normalizePrivateKey(environment.WAFFO_PRIVATE_KEY),
    environment: getWaffoRuntimeEnvironment(environment),
  };
}

export function getWaffoProductId(
  plan: WaffoPlan,
  environment: WaffoEnvironment = process.env,
): string {
  if (plan === "scale" || plan === "scale_pack") assertDistinctScaleProducts(environment);
  if (plan === "subscription" || plan === "pro_49") assertDistinctProProducts(environment);
  return requireSecret(environment[PRODUCT_ID_ENV_BY_PLAN[plan]]);
}

export function getWaffoStoreId(
  environment: WaffoEnvironment = process.env,
): string {
  const storeId = requireSecret(environment.WAFFO_STORE_ID);
  if (!storeId.startsWith("STO_")) throw new WaffoConfigurationError();
  return storeId;
}

export function getWaffoCheckoutCurrency(plan: WaffoPlan): string {
  return CURRENCY_BY_PLAN[plan];
}

export function assertWaffoPlanAvailable(
  plan: WaffoPlan,
  runtimeEnvironment: WaffoRuntimeEnvironment,
): void {
  if (runtimeEnvironment === Environment.Prod && plan === WAFFO_TEST_PLAN) {
    throw new WaffoPlanUnavailableError();
  }
}

export function getWaffoSuccessUrl(
  runtimeEnvironment: WaffoRuntimeEnvironment,
  environment: WaffoEnvironment = process.env,
): string | undefined {
  const configuredUrl = environment.SITE_URL?.trim();
  if (!configuredUrl) {
    if (runtimeEnvironment === Environment.Prod) {
      throw new WaffoConfigurationError();
    }
    return undefined;
  }

  let siteUrl: URL;
  try {
    siteUrl = new URL(configuredUrl);
  } catch {
    throw new WaffoConfigurationError();
  }

  if (runtimeEnvironment === Environment.Prod && siteUrl.protocol !== "https:") {
    throw new WaffoConfigurationError();
  }

  return new URL("/payment/success", siteUrl).toString();
}

export interface RecognizedWaffoPurchase {
  plan: PaidPlan;
  rows: number;
  billing: "one_time" | "monthly";
}

export function recognizeWaffoProduct(
  productId: string | undefined,
  environment: WaffoEnvironment = process.env,
): RecognizedWaffoPurchase | null {
  if (!productId) return null;
  assertDistinctScaleProducts(environment);
  assertDistinctProProducts(environment);

  for (const plan of WAFFO_PLANS) {
    if (!isPaidPlan(plan)) continue;
    const configuredProductId = environment[PRODUCT_ID_ENV_BY_PLAN[plan]]?.trim();
    if (configuredProductId && configuredProductId === productId) {
      const definition = paidPlans[plan];
      return {
        plan,
        rows: definition.rows,
        billing: definition.billing,
      };
    }
  }

  return null;
}
