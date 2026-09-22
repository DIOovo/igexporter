export const PAID_PLAN_KEYS = ["starter", "scale", "scale_pack", "subscription"] as const;

export type PaidPlan = (typeof PAID_PLAN_KEYS)[number];

export interface PaidPlanDefinition {
  key: PaidPlan;
  name: string;
  price: number;
  priceLabel: string;
  billing: "one_time" | "monthly";
  allowanceLabel: string;
  rows: number;
  repeatExports: "standard" | "unlimited";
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
    repeatExports: "standard",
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
    repeatExports: "standard",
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
    repeatExports: "standard",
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
    repeatExports: "unlimited",
    description:
      "Export up to 8,000 Instagram follower records per month. Completed CSV files stay available for download for 24 hours. Designed for users who regularly research and analyze Instagram audiences.",
    cta: "Subscribe",
    recommended: false,
  },
};

export function isPaidPlan(value: unknown): value is PaidPlan {
  return typeof value === "string" && PAID_PLAN_KEYS.includes(value as PaidPlan);
}
