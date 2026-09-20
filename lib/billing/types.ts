import type { PaidPlan } from "@/lib/pricing";

export type BillingPlan = "free" | PaidPlan;
export type BillingMode = "test" | "prod";

export interface BillingStatus {
  plan: BillingPlan;
  subscriptionStatus: "active" | "canceling" | "canceled" | "past_due" | null;
  remainingRows: number;
  totalRows: number;
  billingPeriodEnd: string | null;
  paymentConfirmed: boolean;
  paymentProcessing: boolean;
}

export interface CancellableWaffoSubscription {
  providerSubscriptionId: string;
  status: "active";
  currentPeriodEnd: string | null;
}

export interface CheckoutReference {
  id: string;
  billingSubjectId: string;
  productKey: string;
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
