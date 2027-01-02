import type { BillingPlan, BillingStatus } from "@/lib/billing/types";
import { formatCredits, rowsToExportCredits } from "@/lib/credits";

const BILLING_PLANS = new Set<BillingPlan>(["free", "starter", "scale", "scale_pack", "subscription", "pro_49", "pro_bundle", "pro_bundle_annual"]);

const PAID_PLAN_LABELS: Record<Exclude<BillingPlan, "free">, string> = {
  starter: "Starter Plan",
  scale: "Advanced Plan",
  scale_pack: "Scale",
  subscription: "Pro Monthly",
  pro_49: "Pro Monthly",
  pro_bundle: "Pro Membership",
  pro_bundle_annual: "Pro Membership Annual",
};

export interface ExportCreditsPresentation {
  creditsLabel: string;
  rowsLabel: string;
  planLabel: string | null;
}

export function isBillingStatus(value: unknown): value is BillingStatus {
  if (!value || typeof value !== "object") return false;
  const status = value as Partial<BillingStatus>;
  return typeof status.plan === "string"
    && BILLING_PLANS.has(status.plan as BillingPlan)
    && typeof status.remainingRows === "number"
    && Number.isFinite(status.remainingRows)
    && status.remainingRows >= 0;
}

export function getExportCreditsPresentation(
  status: Pick<BillingStatus, "plan" | "remainingRows">,
): ExportCreditsPresentation {
  const planLabel = status.plan === "free" ? null : PAID_PLAN_LABELS[status.plan];

  if (status.remainingRows === 0) {
    return {
      creditsLabel: "No Export Credits remaining",
      rowsLabel: "0 follower rows remaining",
      planLabel,
    };
  }

  const credits = formatCredits(rowsToExportCredits(status.remainingRows));
  const rows = status.remainingRows.toLocaleString("en-US");
  return {
    creditsLabel: `${credits} Export Credits available`,
    rowsLabel: status.plan === "free"
      ? `Free allowance · up to ${rows} follower rows`
      : `Up to ${rows} follower rows`,
    planLabel,
  };
}

export interface PaymentCreditsPresentation {
  heading: string;
  creditsLabel: string;
  rowsLabel: string;
  planLabel: string | null;
}

export function getPaymentCreditsPresentation(
  status: Pick<BillingStatus, "plan" | "remainingRows">,
): PaymentCreditsPresentation {
  const planLabel = status.plan === "free" ? null : PAID_PLAN_LABELS[status.plan];
  return {
    heading: "Export Credits available",
    creditsLabel: `${formatCredits(rowsToExportCredits(status.remainingRows))} Export Credits available`,
    rowsLabel: `Equivalent to ${status.remainingRows.toLocaleString("en-US")} exportable rows`,
    planLabel,
  };
}
