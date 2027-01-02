import type { PaidPlan } from "@/lib/pricing";
import type { ProPlan } from "@/lib/pricing";

export type BillingPlan = "free" | PaidPlan;
export type BillingMode = "test" | "prod";

export interface BillingStatus {
  plan: BillingPlan;
  subscriptionStatus: "active" | "canceling" | "canceled" | "past_due" | null;
  subscriptionProductKey: ProPlan | null;
  remainingRows: number;
  totalRows: number;
  secondExportTrialExpiresAt?: string;
  billingPeriodEnd: string | null;
  paymentConfirmed: boolean;
  paymentProcessing: boolean;
}

export interface CancellableWaffoSubscription {
  providerSubscriptionId: string;
  productKey: ProPlan;
  status: "active";
  currentPeriodEnd: string | null;
  currentPeriodStart?: string | null;
}

export interface StoredWaffoSubscription {
  providerSubscriptionId: string;
  subjectId: string;
  productKey: ProPlan;
  status: "active" | "canceling" | "canceled" | "past_due";
  periodStart: string | null;
  periodEnd: string | null;
  orderId: string;
}

export interface ProPlanChangeReference {
  checkoutReferenceId: string;
  providerSubscriptionId: string;
  subjectId: string;
  status: "pending" | "completed" | "failed" | "expired";
  originPeriodStart: string;
  originPeriodEnd: string;
}

export interface CheckoutReference {
  id: string;
  billingSubjectId: string;
  productKey: string;
  annualSwitchFrom?: string;
  mode: BillingMode;
  status: string;
}

export interface PaymentEventClaim {
  claimed: boolean;
  duplicate: boolean;
  status: string;
  claimToken: string | null;
}

export interface RowReservation {
  usageId: string;
  reservedRows: number;
  remainingRows: number;
}

export interface BillingCustomer {
  id: string;
  emailIdentityHmac: string;
  canonicalSubjectId: string;
  createdAt: string;
  updatedAt: string;
}

export interface BillingCustomerBinding {
  outcome: "created" | "existing" | "conflict";
  customerId: string;
  canonicalSubjectId: string;
}

export type BuyerIdentityObservation =
  | "created_customer"
  | "canonical_match"
  | "pending_verification"
  | "already_observed";

export interface BillingRecoveryResult {
  canonicalSubjectId: string | null;
}
