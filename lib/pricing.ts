import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";

export const PAID_PLAN_KEYS = ["starter", "scale", "scale_pack", "subscription", "pro_49"] as const;
export const PUBLIC_PAID_PLAN_KEYS = ["starter", "scale", "scale_pack", "pro_49"] as const;

export type PaidPlan = (typeof PAID_PLAN_KEYS)[number];

export interface PaidPlanDefinition {
  key: PaidPlan;
  name: string;
  price: number;
  priceLabel: string;
  billing: "one_time" | "monthly";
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
    allowanceLabel: "Up to 3,000 follower rows",
    rows: 3_000,
    description:
      "Export up to 3,000 Instagram follower records to CSV with a one-time purchase. Ideal for audience research, competitor analysis, and influencer outreach.",
    cta: "Buy Starter",
    recommended: true,
  },
  scale: {
    key: "scale",
    name: "Advanced Export Pack",
    price: 39,
    priceLabel: "$39",
    billing: "one_time",
    allowanceLabel: "Up to 8,000 follower rows",
    rows: 8_000,
    description:
      "Export up to 8,000 Instagram follower records to CSV with a one-time purchase. Built for larger audience research and higher-volume exports.",
    cta: "Buy Advanced",
    recommended: false,
  },
  scale_pack: {
    key: "scale_pack",
    name: "Scale",
    price: 149,
    priceLabel: "$149",
    billing: "one_time",
    allowanceLabel: "Up to 50,000 follower rows",
    rows: 50_000,
    description:
      "Export up to 50,000 Instagram follower records with a one-time purchase. Built for large-scale audience research and high-volume exports. Unused rows expire 12 months after purchase.",
    cta: "Buy Scale",
    recommended: false,
  },
  subscription: {
    key: "subscription",
    name: "Pro Monthly",
    price: 29,
    priceLabel: "$29/month",
    billing: "monthly",
    allowanceLabel: "8,000 follower rows per month",
    rows: 8_000,
    description:
      `Export up to 8,000 Instagram follower records per month. Completed CSV files stay available for download for ${EXPORT_JOB_DOWNLOAD_HOURS} hours. Designed for users who regularly research and analyze Instagram audiences.`,
    cta: "Subscribe",
    recommended: false,
  },
  pro_49: {
    key: "pro_49",
    name: "Pro Monthly",
    price: 49,
    priceLabel: "$49/month",
    billing: "monthly",
    allowanceLabel: "25,000 follower rows per month",
    rows: 25_000,
    description:
      `Export up to 25,000 Instagram follower records per month. Unused monthly rows do not roll over. Completed CSV files stay available for download for ${EXPORT_JOB_DOWNLOAD_HOURS} hours.`,
    cta: "Subscribe",
    recommended: false,
  },
};

export type ProPlan = "subscription" | "pro_49";

export function isProPlan(plan: unknown): plan is ProPlan {
  return plan === "subscription" || plan === "pro_49";
}

export function isPaidPlan(value: unknown): value is PaidPlan {
  return typeof value === "string" && PAID_PLAN_KEYS.includes(value as PaidPlan);
}
