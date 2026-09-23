import type { BillingStatus } from "@/lib/billing/types";
import { isProPlan } from "@/lib/pricing";

export type FollowerTrackerProCardState =
  | "upgrade"
  | "current-pro"
  | "active-subscription"
  | "canceling-subscription";

export function getFollowerTrackerProCardState(
  status: Pick<BillingStatus, "plan" | "subscriptionStatus">,
): FollowerTrackerProCardState {
  if (!isProPlan(status.plan)) return "upgrade";
  if (status.subscriptionStatus === "active") return "active-subscription";
  if (status.subscriptionStatus === "canceling") return "canceling-subscription";
  return "current-pro";
}
