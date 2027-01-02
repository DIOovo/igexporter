import "server-only";

import { Environment } from "@waffo/pancake-ts";

import {
  BUNDLE_ANNUAL_PLAN,
  BUNDLE_PRO_PLAN,
  isBundlePlan,
  isPaidPlan,
  isTrackingPaidPlan,
  paidPlans,
  trackingPlans,
  type PaidPlan,
  type TrackingPaidPlan,
} from "@/lib/pricing";
import { normalizeWaffoPrivateKey } from "@/lib/waffo/private-key";

export const WAFFO_TEST_PLAN = "test" as const;
export const WAFFO_PLANS = [
  "starter", "scale", "scale_pack", "subscription", "pro_49", BUNDLE_PRO_PLAN, BUNDLE_ANNUAL_PLAN,
  "tracking_weekly", "tracking_pro", "tracking_plus", "tracking_yearly",
  WAFFO_TEST_PLAN,
] as const;

export type WaffoPlan = (typeof WAFFO_PLANS)[number];
export type WaffoRuntimeEnvironment = `${Environment}`;

type WaffoEnvironment = Readonly<Record<string, string | undefined>>;

const PRODUCT_ID_ENV_BY_PLAN: Record<WaffoPlan, string> = {
  starter: "WAFFO_PRODUCT_ID_19",
  scale: "WAFFO_PRODUCT_ID_39",
  scale_pack: "WAFFO_PRODUCT_ID_SCALE_149",
  subscription: "WAFFO_PRODUCT_ID_SUBSCRIPTION_29",
  pro_49: "WAFFO_PRODUCT_ID_PRO_49",
  pro_bundle: "WAFFO_PRODUCT_ID_BUNDLE_PRO",
  pro_bundle_annual: "WAFFO_PRODUCT_ID_BUNDLE_ANNUAL",
  tracking_weekly: "WAFFO_PRODUCT_ID_TRACKING_WEEKLY",
  tracking_pro: "WAFFO_PRODUCT_ID_TRACKING_PRO",
  tracking_plus: "WAFFO_PRODUCT_ID_TRACKING_PLUS",
  tracking_yearly: "WAFFO_PRODUCT_ID_TRACKING_YEARLY",
  test: "WAFFO_PRODUCT_ID_test",
};

const CURRENCY_BY_PLAN: Record<WaffoPlan, string> = {
  starter: "USD",
  scale: "USD",
  scale_pack: "USD",
  subscription: "USD",
  pro_49: "USD",
  pro_bundle: "USD",
  pro_bundle_annual: "USD",
  tracking_weekly: "USD",
  tracking_pro: "USD",
  tracking_plus: "USD",
  tracking_yearly: "USD",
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
  if (isBundlePlan(plan) && !bundleProductId(plan, environment)) throw new WaffoConfigurationError();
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

export type RecognizedWaffoPurchase =
  | { plan: PaidPlan; productLine: "export"; rows: number; billing: "one_time" | "monthly" | "yearly" }
  | { plan: TrackingPaidPlan; productLine: "tracking"; capacity: number; billing: "weekly" | "monthly" | "yearly" };

function bundleProductId(plan: typeof BUNDLE_PRO_PLAN | typeof BUNDLE_ANNUAL_PLAN, environment: WaffoEnvironment): string | undefined {
  const productId = environment[PRODUCT_ID_ENV_BY_PLAN[plan]]?.trim();
  if (!productId?.startsWith("PROD_")) return undefined;
  return WAFFO_PLANS.some((otherPlan) =>
    otherPlan !== plan && environment[PRODUCT_ID_ENV_BY_PLAN[otherPlan]]?.trim() === productId)
    ? undefined : productId;
}

export function isBundleCheckoutEnabled(environment: WaffoEnvironment = process.env): boolean {
  return environment.WAFFO_BUNDLE_PRO_ENABLED === "true" && Boolean(bundleProductId(BUNDLE_PRO_PLAN, environment));
}

export function isAnnualMembershipEnabled(environment: WaffoEnvironment = process.env): boolean {
  return isBundleCheckoutEnabled(environment) && environment.WAFFO_BUNDLE_ANNUAL_ENABLED === "true"
    && Boolean(bundleProductId(BUNDLE_ANNUAL_PLAN, environment));
}

export function isWaffoProductConfigured(
  plan: WaffoPlan,
  environment: WaffoEnvironment = process.env,
): boolean {
  return isBundlePlan(plan) ? Boolean(bundleProductId(plan, environment)) : Boolean(environment[PRODUCT_ID_ENV_BY_PLAN[plan]]?.trim());
}

export function recognizeWaffoProduct(
  productId: string | undefined,
  environment: WaffoEnvironment = process.env,
): RecognizedWaffoPurchase | null {
  if (!productId) return null;
  assertDistinctScaleProducts(environment);
  assertDistinctProProducts(environment);

  for (const plan of WAFFO_PLANS) {
    if (!isPaidPlan(plan) && !isTrackingPaidPlan(plan)) continue;
    const configuredProductId = isBundlePlan(plan)
      ? bundleProductId(plan, environment) : environment[PRODUCT_ID_ENV_BY_PLAN[plan]]?.trim();
    if (configuredProductId && configuredProductId === productId) {
      if (isPaidPlan(plan)) {
        const definition = paidPlans[plan];
        return { plan, productLine: "export", rows: definition.rows, billing: definition.billing };
      }
      const definition = trackingPlans[plan as TrackingPaidPlan];
      if (definition.billing === "free") return null;
      return { plan, productLine: "tracking", capacity: definition.capacity, billing: definition.billing };
    }
  }

  return null;
}
