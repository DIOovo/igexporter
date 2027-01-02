import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";

export const BUNDLE_PRO_PLAN = "pro_bundle" as const;
export const BUNDLE_ANNUAL_PLAN = "pro_bundle_annual" as const;
export const PAID_PLAN_KEYS = ["starter", "scale", "scale_pack", "subscription", "pro_49", BUNDLE_PRO_PLAN, BUNDLE_ANNUAL_PLAN] as const;

export function isBundlePlan(plan: unknown): plan is typeof BUNDLE_PRO_PLAN | typeof BUNDLE_ANNUAL_PLAN {
  return plan === BUNDLE_PRO_PLAN || plan === BUNDLE_ANNUAL_PLAN;
}
export const BUNDLE_TRACKING_CAPACITY = 5_000;
export const ONE_TIME_EXPORT_PLAN_KEYS = ["starter", "scale", "scale_pack"] as const;
export const PUBLIC_PAID_PLAN_KEYS = [...ONE_TIME_EXPORT_PLAN_KEYS, "pro_49"] as const;

export type PaidPlan = (typeof PAID_PLAN_KEYS)[number];

export function formatExportUnitPrice(price: number, rows: number): string {
  return `$${(price / rows * 1_000).toFixed(2)}`;
}

export interface PaidPlanDefinition {
  key: PaidPlan;
  name: string;
  price: number;
  priceLabel: string;
  billing: "one_time" | "monthly" | "yearly";
  allowanceLabel: string;
  rows: number;
  description: string;
  cta: string;
  recommended: boolean;
}

export const paidPlans: Record<PaidPlan, PaidPlanDefinition> = {
  starter: {
    key: "starter",
    name: "Starter Export Pack",
    price: 19,
    priceLabel: "$19",
    billing: "one_time",
    allowanceLabel: "300 Export Credits — Export up to 3,000 rows",
    rows: 3_000,
    description:
      "300 Export Credits (up to 3,000 Instagram follower records) to CSV with a one-time purchase. Export Credits are valid for 12 months from purchase and are only used when records are successfully exported. Ideal for audience research, competitor analysis, and influencer outreach.",
    cta: "Buy Starter",
    recommended: false,
  },
  scale: {
    key: "scale",
    name: "Advanced Export Pack",
    price: 39,
    priceLabel: "$39",
    billing: "one_time",
    allowanceLabel: "800 Export Credits — Export up to 8,000 rows",
    rows: 8_000,
    description:
      "800 Export Credits (up to 8,000 Instagram follower records) to CSV with a one-time purchase. Export Credits are valid for 12 months from purchase and are only used when records are successfully exported. Built for larger audience research and higher-volume exports.",
    cta: "Buy Advanced",
    recommended: false,
  },
  scale_pack: {
    key: "scale_pack",
    name: "Scale",
    price: 149,
    priceLabel: "$149",
    billing: "one_time",
    allowanceLabel: "5,000 Export Credits — Export up to 50,000 rows",
    rows: 50_000,
    description:
      "5,000 Export Credits (up to 50,000 Instagram follower records) with a one-time purchase. Built for large-scale audience research and high-volume exports. Export Credits are valid for 12 months from purchase and are only used when records are successfully exported.",
    cta: "Buy Scale",
    recommended: false,
  },
  subscription: {
    key: "subscription",
    name: "Pro Monthly",
    price: 29,
    priceLabel: "$29/month",
    billing: "monthly",
    allowanceLabel: "800 Export Credits per month — Export up to 8,000 rows/month",
    rows: 8_000,
    description:
      `800 Export Credits per month (up to 8,000 Instagram follower records per month). Completed CSV files stay available for download for ${EXPORT_JOB_DOWNLOAD_HOURS} hours. Designed for users who regularly research and analyze Instagram audiences.`,
    cta: "Subscribe",
    recommended: false,
  },
  pro_49: {
    key: "pro_49",
    name: "Export Pro Monthly",
    price: 49,
    priceLabel: "$49/month",
    billing: "monthly",
    allowanceLabel: "2,500 Export Credits per month — Export up to 25,000 rows/month",
    rows: 25_000,
    description:
      `2,500 Export Credits per month (up to 25,000 Instagram follower records). Unused Export Credits do not roll over. Completed CSV files stay available for download for ${EXPORT_JOB_DOWNLOAD_HOURS} hours.`,
    cta: "Subscribe",
    recommended: false,
  },
  [BUNDLE_PRO_PLAN]: {
    key: BUNDLE_PRO_PLAN,
    name: "Pro Membership",
    price: 49,
    priceLabel: "$49/month",
    billing: "monthly",
    allowanceLabel: "2,500 Export Credits — Export up to 25,000 rows/month",
    rows: 25_000,
    description: "Export follower and following lists, compare follower identities over time, and download available unfollower results as CSV. Unused Export Credits do not roll over.",
    cta: "Subscribe to Pro",
    recommended: false,
  },
  [BUNDLE_ANNUAL_PLAN]: {
    key: BUNDLE_ANNUAL_PLAN,
    name: "Pro Membership Annual",
    price: 500,
    priceLabel: "$500/year",
    billing: "yearly",
    allowanceLabel: "2,500 Export Credits per month — Export up to 25,000 rows/month",
    rows: 25_000,
    description: "Annual Pro Membership includes the same monthly export allowance and identity-level follower tracking as monthly Pro.",
    cta: "Continue to annual checkout",
    recommended: false,
  },
};

export const TRACKING_PAID_PLAN_KEYS = [
  "tracking_weekly",
  "tracking_pro",
  "tracking_plus",
  "tracking_yearly",
] as const;

export type TrackingPaidPlan = (typeof TRACKING_PAID_PLAN_KEYS)[number];
export type TrackingPlan = "tracking_free" | TrackingPaidPlan;

export interface TrackingPlanDefinition {
  key: TrackingPlan;
  name: string;
  price: number;
  priceLabel: string;
  billing: "free" | "weekly" | "monthly" | "yearly";
  capacity: number;
  capacityLabel: string;
  description: string;
  cta: string;
  recommended: boolean;
  identityTracking: boolean;
}

export const trackingPlans: Record<TrackingPlan, TrackingPlanDefinition> = {
  tracking_free: {
    key: "tracking_free",
    name: "Tracking Free",
    price: 0,
    priceLabel: "$0",
    billing: "free",
    capacity: 0,
    capacityLabel: "Follower-count history",
    description: "Track follower counts and net gain or loss over time. Identity-level unfollower lists and CSV are not included.",
    cta: "Start free",
    recommended: false,
    identityTracking: false,
  },
  tracking_weekly: {
    key: "tracking_weekly",
    name: "Tracking Weekly",
    price: 4.99,
    priceLabel: "$4.99/week",
    billing: "weekly",
    capacity: 4_000,
    capacityLabel: "400 Tracking Credits — Monitor up to 4,000 followers",
    description: "Identity-level unfollower comparison, CSV results, and snapshot history. Tracking Credits are occupied only while you monitor a profile and are released when you stop tracking it. Weekly billing.",
    cta: "Choose Weekly",
    recommended: false,
    identityTracking: true,
  },
  tracking_pro: {
    key: "tracking_pro",
    name: "Tracking Pro",
    price: 29,
    priceLabel: "$29/month",
    billing: "monthly",
    capacity: 5_000,
    capacityLabel: "500 Tracking Credits — Monitor up to 5,000 followers",
    description: "Identity-level unfollower comparison, CSV results, and snapshot history for monitored public profiles. Tracking Credits are occupied only while you monitor a profile and are released when you stop tracking it.",
    cta: "Choose Tracking Pro",
    recommended: false,
    identityTracking: true,
  },
  tracking_plus: {
    key: "tracking_plus",
    name: "Tracking Plus",
    price: 49,
    priceLabel: "$49/month",
    billing: "monthly",
    capacity: 10_000,
    capacityLabel: "1,000 Tracking Credits — Monitor up to 10,000 followers",
    description: "The largest supported identity-level monitoring capacity, with CSV results and snapshot history. Tracking Credits are occupied only while you monitor a profile and are released when you stop tracking it.",
    cta: "Choose Tracking Plus",
    recommended: false,
    identityTracking: true,
  },
  tracking_yearly: {
    key: "tracking_yearly",
    name: "Tracking Pro Yearly",
    price: 290,
    priceLabel: "$290/year",
    billing: "yearly",
    capacity: 5_000,
    capacityLabel: "500 Tracking Credits — Monitor up to 5,000 followers",
    description: "The same identity-level tracking features and capacity as Tracking Pro, billed yearly. Tracking Credits are occupied only while you monitor a profile and are released when you stop tracking it.",
    cta: "Choose Pro Yearly",
    recommended: false,
    identityTracking: true,
  },
};

export type PurchasablePlan = PaidPlan | TrackingPaidPlan;

export function isTrackingPaidPlan(value: unknown): value is TrackingPaidPlan {
  return typeof value === "string" && TRACKING_PAID_PLAN_KEYS.includes(value as TrackingPaidPlan);
}

export function isPurchasablePlan(value: unknown): value is PurchasablePlan {
  return isPaidPlan(value) || isTrackingPaidPlan(value);
}

export const PRO_PLAN_KEYS = ["subscription", "pro_49", BUNDLE_PRO_PLAN, BUNDLE_ANNUAL_PLAN] as const;
export type ProPlan = (typeof PRO_PLAN_KEYS)[number];

export function isProPlan(plan: unknown): plan is ProPlan {
  return typeof plan === "string" && PRO_PLAN_KEYS.includes(plan as ProPlan);
}

export function isPaidPlan(value: unknown): value is PaidPlan {
  return typeof value === "string" && PAID_PLAN_KEYS.includes(value as PaidPlan);
}
