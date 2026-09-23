import type { BillingPlan, BillingStatus } from "@/lib/billing/types";

const BILLING_PLANS = new Set<BillingPlan>(["free", "starter", "scale", "scale_pack", "subscription", "pro_49"]);

const PAID_PLAN_LABELS: Record<Exclude<BillingPlan, "free">, string> = {
  starter: "Starter Plan",
  scale: "Advanced Plan",
  scale_pack: "Scale",
  subscription: "Pro Monthly",
  pro_49: "Pro Monthly",
};

export interface ExportCreditsPresentation {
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
  if (status.remainingRows === 0) {
    return {
      rowsLabel: "No rows remaining",
      planLabel: status.plan === "free" ? null : PAID_PLAN_LABELS[status.plan],
    };
  }

  return {
    rowsLabel: status.plan === "free"
      ? `${status.remainingRows.toLocaleString("en-US")} free rows available`
      : `${status.remainingRows.toLocaleString("en-US")} rows available`,
    planLabel: status.plan === "free" ? null : PAID_PLAN_LABELS[status.plan],
  };
}
