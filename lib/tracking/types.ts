import type { TrackingPaidPlan, TrackingPlan } from "@/lib/pricing";

export interface TrackingStatus {
  plan: TrackingPlan;
  status: "active" | "canceling" | "canceled" | "past_due" | "expired" | null;
  capacityLimit: number;
  capacityUsed: number;
  capacityOverage: boolean;
  currentPeriodEnd: string | null;
}

export interface StoredTrackingSubscription {
  providerSubscriptionId: string;
  subjectId: string;
  productKey: TrackingPaidPlan;
  status: "active" | "canceling" | "canceled" | "past_due";
  periodStart: string | null;
  periodEnd: string | null;
  orderId: string;
}
