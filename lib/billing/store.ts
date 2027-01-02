import "server-only";

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  BUNDLE_ANNUAL_PLAN, BUNDLE_PRO_PLAN, BUNDLE_TRACKING_CAPACITY, isBundlePlan, isPaidPlan, isProPlan, paidPlans, PRO_PLAN_KEYS,
  type PaidPlan, type ProPlan, type PurchasablePlan,
} from "@/lib/pricing";
import type {
  BillingCustomer,
  BillingCustomerBinding,
  BillingRecoveryResult,
  BuyerIdentityObservation,
  BillingMode,
  BillingStatus,
  CancellableWaffoSubscription,
  CheckoutReference,
  PaymentEventClaim,
  RowReservation,
  StoredWaffoSubscription,
  ProPlanChangeReference,
} from "@/lib/billing/types";

export class BillingConfigurationError extends Error {
  constructor() {
    super("Durable billing storage is not configured.");
    this.name = "BillingConfigurationError";
  }
}

export class NoActiveSubscriptionError extends Error {
  constructor() {
    super("No active subscription is available to cancel.");
    this.name = "NoActiveSubscriptionError";
  }
}

export class AmbiguousSubscriptionError extends Error {
  constructor() {
    super("Multiple active subscriptions require support review.");
    this.name = "AmbiguousSubscriptionError";
  }
}

export class BundleCheckoutConflict extends Error {
  constructor(readonly code: "MEMBERSHIP_ALREADY_EXISTS" | "MEMBERSHIP_CHECKOUT_PENDING") {
    super(code);
    this.name = "BundleCheckoutConflict";
  }
}

type Admin = SupabaseClient;

function adminClient(environment: NodeJS.ProcessEnv = process.env): Admin {
  const url = environment.SUPABASE_URL?.trim();
  const key = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new BillingConfigurationError();
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function fail(error: { message: string } | null, message: string): void {
  if (error) throw new Error(message);
}

export class SupabaseBillingStore {
  constructor(private readonly admin: Admin = adminClient()) {}

  async ensureBillingSubject(subjectId: string): Promise<void> {
    const result = await this.admin.rpc("ensure_billing_subject", { p_subject_id: subjectId });
    fail(result.error, "Billing identity could not be persisted.");
  }

  async claimSecondExportTrial(subjectId: string): Promise<"bonus" | "control" | "ineligible"> {
    const result = await this.admin.rpc("claim_second_export_trial", { p_subject_id: subjectId });
    fail(result.error, "The second export trial could not be checked.");
    return result.data === "bonus" || result.data === "control" ? result.data : "ineligible";
  }

  async resolveCanonicalSubject(subjectId: string): Promise<string> {
    const result = await this.admin.from("billing_customer_subjects")
      .select("verification_state,customer:billing_customers!inner(canonical_subject_id)")
      .eq("billing_subject_id", subjectId)
      .eq("verification_state", "verified")
      .maybeSingle();
    fail(result.error, "Billing identity could not be resolved.");
    if (!result.data || result.data.verification_state !== "verified") return subjectId;

    const relation = result.data.customer as
      | { canonical_subject_id?: unknown }
      | Array<{ canonical_subject_id?: unknown }>
      | null;
    const customer = Array.isArray(relation) ? relation[0] : relation;
    const canonicalSubjectId = customer?.canonical_subject_id;
    return typeof canonicalSubjectId === "string" ? canonicalSubjectId : subjectId;
  }

  async findBillingCustomerByEmailHmac(emailIdentityHmac: string): Promise<BillingCustomer | null> {
    const result = await this.admin.from("billing_customers")
      .select("id,email_identity_hmac,canonical_subject_id,created_at,updated_at")
      .eq("email_identity_hmac", emailIdentityHmac)
      .maybeSingle();
    fail(result.error, "Billing customer could not be loaded.");
    if (!result.data) return null;
    return {
      id: result.data.id,
      emailIdentityHmac: result.data.email_identity_hmac,
      canonicalSubjectId: result.data.canonical_subject_id,
      createdAt: result.data.created_at,
      updatedAt: result.data.updated_at,
    };
  }

  async findOrCreateBillingCustomer(
    emailIdentityHmac: string,
    subjectId: string,
  ): Promise<BillingCustomerBinding> {
    const result = await this.admin.rpc("find_or_create_billing_customer", {
      p_email_identity_hmac: emailIdentityHmac,
      p_subject_id: subjectId,
    });
    fail(result.error, "Billing customer could not be persisted.");
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as {
      binding_outcome: BillingCustomerBinding["outcome"];
      returned_customer_id: string;
      returned_canonical_subject_id: string;
    } | null;
    if (!row || !["created", "existing", "conflict"].includes(row.binding_outcome)) {
      throw new Error("Billing customer binding returned no result.");
    }
    return {
      outcome: row.binding_outcome,
      customerId: row.returned_customer_id,
      canonicalSubjectId: row.returned_canonical_subject_id,
    };
  }

  async observeBuyerIdentity(input: {
    subjectId: string;
    emailIdentityHmac: string;
    providerOrderId: string;
  }): Promise<BuyerIdentityObservation> {
    const binding = await this.findOrCreateBillingCustomer(
      input.emailIdentityHmac,
      input.subjectId,
    );
    if (binding.outcome === "created") return "created_customer";
    if (
      binding.outcome === "existing"
      && binding.canonicalSubjectId === input.subjectId
    ) {
      return "canonical_match";
    }

    const claim = await this.admin.from("billing_identity_claims").insert({
      customer_id: binding.customerId,
      billing_subject_id: input.subjectId,
      provider: "waffo",
      provider_order_id: input.providerOrderId,
      status: "pending",
    });
    if (claim.error?.code === "23505") return "already_observed";
    fail(claim.error, "Billing identity claim could not be persisted.");
    return "pending_verification";
  }

  async mergeBillingSubject(sourceSubjectId: string, targetSubjectId: string): Promise<void> {
    const result = await this.admin.rpc("merge_billing_subject", {
      p_source_subject_id: sourceSubjectId,
      p_target_subject_id: targetSubjectId,
    });
    if (result.error || result.data !== true) {
      throw new Error("Billing subjects could not be merged.");
    }
  }

  async verifyAndMergeBillingSubject(
    subjectId: string,
    emailIdentityHmac: string,
  ): Promise<BillingRecoveryResult> {
    const result = await this.admin.rpc("verify_and_merge_billing_subject", {
      p_subject_id: subjectId,
      p_email_identity_hmac: emailIdentityHmac,
    });
    fail(result.error, "Billing recovery could not be completed.");
    return {
      canonicalSubjectId: typeof result.data === "string" ? result.data : null,
    };
  }

  async createCheckoutReference(subjectId: string, productKey: string, mode: BillingMode): Promise<string> {
    const id = randomUUID();
    if (productKey === BUNDLE_PRO_PLAN) {
      const result = await this.admin.rpc("create_bundle_checkout_reference", {
        p_subject_id: subjectId, p_mode: mode, p_id: id,
      });
      if (result.error?.message === "membership subscription already exists") {
        throw new BundleCheckoutConflict("MEMBERSHIP_ALREADY_EXISTS");
      }
      if (result.error?.message === "membership checkout already pending") {
        throw new BundleCheckoutConflict("MEMBERSHIP_CHECKOUT_PENDING");
      }
      fail(result.error, "Membership checkout reference could not be persisted.");
      return id;
    }
    const result = await this.admin.from("checkout_references").insert({
      id,
      billing_subject_id: subjectId,
      product_key: productKey,
      mode,
    });
    fail(result.error, "Checkout reference could not be persisted.");
    return id;
  }

  async createAnnualMembershipCheckout(subjectId: string, mode: BillingMode): Promise<{ id: string; originOrderId: string | null }> {
    const id = randomUUID();
    const result = await this.admin.rpc("create_annual_membership_checkout", {
      p_subject_id: subjectId, p_mode: mode, p_id: id,
    });
    if (result.error?.message === "membership subscription already exists") {
      throw new BundleCheckoutConflict("MEMBERSHIP_ALREADY_EXISTS");
    }
    if (result.error?.message === "membership checkout already pending") {
      throw new BundleCheckoutConflict("MEMBERSHIP_CHECKOUT_PENDING");
    }
    fail(result.error, "Annual membership checkout could not be persisted.");
    return { id, originOrderId: typeof result.data === "string" ? result.data : null };
  }

  async postponeAnnualCheckout(referenceId: string, effectiveAt: string): Promise<void> {
    const expiresAt = new Date(Date.parse(effectiveAt) + 86_400_000).toISOString();
    const result = await this.admin.from("checkout_references").update({ expires_at: expiresAt })
      .eq("id", referenceId).eq("status", "pending").lt("expires_at", expiresAt);
    fail(result.error, "Scheduled membership switch could not be persisted.");
  }

  async attachCheckoutSession(referenceId: string, sessionId: string, expiresAt: string): Promise<void> {
    const result = await this.admin.from("checkout_references")
      .update({ provider_session_id: sessionId, expires_at: expiresAt, updated_at: new Date().toISOString() })
      .eq("id", referenceId);
    fail(result.error, "Checkout session could not be persisted.");
  }

  async getCheckoutReference(referenceId: string): Promise<CheckoutReference | null> {
    const result = await this.admin.from("checkout_references")
      .select("id,billing_subject_id,product_key,mode,status,annual_switch_from")
      .eq("id", referenceId).maybeSingle();
    fail(result.error, "Checkout reference could not be loaded.");
    if (!result.data) return null;
    return {
      id: result.data.id,
      billingSubjectId: result.data.billing_subject_id,
      productKey: result.data.product_key,
      ...(result.data.annual_switch_from ? { annualSwitchFrom: result.data.annual_switch_from } : {}),
      mode: result.data.mode as BillingMode,
      status: result.data.status,
    };
  }

  async beginPaymentEvent(input: {
    eventId: string;
    eventType: string;
    mode: BillingMode;
    providerOrderId: string;
    normalizedPayload: Record<string, unknown>;
  }): Promise<PaymentEventClaim> {
    const result = await this.admin.rpc("begin_payment_event", {
      p_provider: "waffo",
      p_event_id: input.eventId,
      p_event_type: input.eventType,
      p_mode: input.mode,
      p_provider_order_id: input.providerOrderId,
      p_normalized_payload: input.normalizedPayload,
      p_retry_after_seconds: 300,
    });
    fail(result.error, "Payment event could not be claimed.");
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as {
      claimed: boolean;
      duplicate: boolean;
      event_status: string;
      returned_claim_token: string | null;
    } | null;
    if (!row) throw new Error("Payment event claim returned no result.");
    return {
      claimed: row.claimed,
      duplicate: row.duplicate,
      status: row.event_status,
      claimToken: row.returned_claim_token,
    };
  }

  async markPaymentEvent(eventId: string, claimToken: string, status: "processed" | "failed", errorCode?: string): Promise<void> {
    const result = await this.admin.from("payment_events").update({
      status,
      error_code: errorCode?.slice(0, 100) ?? null,
      processed_at: status === "processed" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("provider", "waffo").eq("provider_event_id", eventId)
      .eq("claim_token", claimToken).eq("status", "processing").select("id").maybeSingle();
    fail(result.error, "Payment event status could not be persisted.");
    if (!result.data) throw new Error("Payment event claim is no longer current.");
  }

  async recordOrder(input: {
    providerOrderId: string;
    checkout: CheckoutReference;
    plan: PurchasablePlan;
    billingType: "one_time" | "weekly" | "monthly" | "yearly";
    status: string;
    currency: string;
    amount: string;
  }): Promise<string> {
    const id = randomUUID();
    const inserted = await this.admin.from("orders").insert({
      id,
      provider: "waffo",
      provider_order_id: input.providerOrderId,
      checkout_reference_id: input.checkout.id,
      billing_subject_id: input.checkout.billingSubjectId,
      product_key: input.plan,
      billing_type: input.billingType,
      status: input.status,
      currency: input.currency,
      amount: input.amount,
    }).select("id,billing_subject_id,product_key,status").single();
    if (!inserted.error && inserted.data) return inserted.data.id;
    if (inserted.error?.code !== "23505") throw new Error("Payment order could not be persisted.");
    const existing = await this.admin.from("orders").select("id,billing_subject_id,product_key,status")
      .eq("provider", "waffo").eq("provider_order_id", input.providerOrderId).single();
    fail(existing.error, "Existing payment order could not be loaded.");
    if (!existing.data || existing.data.billing_subject_id !== input.checkout.billingSubjectId || existing.data.product_key !== input.plan) {
      throw new Error("Payment order identity conflict.");
    }
    if (existing.data.status !== "refunded") {
      const updated = await this.admin.from("orders").update({
        status: input.status,
        currency: input.currency,
        amount: input.amount,
        updated_at: new Date().toISOString(),
      }).eq("id", existing.data.id);
      fail(updated.error, "Payment order state could not be updated.");
    }
    return existing.data.id;
  }

  async insertGrant(input: {
    subjectId: string;
    plan: PaidPlan;
    rows: number;
    grantKey: string;
    orderId?: string;
    periodStart?: string;
    periodEnd?: string;
  }): Promise<"granted" | "existing"> {
    const result = await this.admin.rpc("grant_entitlement_rows", {
      p_subject_id: input.subjectId,
      p_plan: input.plan,
      p_rows: input.rows,
      p_grant_key: input.grantKey,
      p_order_id: input.orderId ?? null,
      p_period_start: input.periodStart ?? null,
      p_period_end: input.periodEnd ?? null,
    });
    fail(result.error, "Entitlement grant could not be persisted.");
    return result.data === true ? "granted" : "existing";
  }

  async syncBundleSubscription(input: {
    providerSubscriptionId: string;
    subjectId: string;
    status: StoredWaffoSubscription["status"];
    periodStart: string | null;
    periodEnd: string | null;
    eventAt: string;
    grantExport: boolean;
    annual?: boolean;
    switchFromMonthly?: boolean;
  }): Promise<boolean> {
    const result = await this.admin.rpc(input.annual ? "sync_annual_membership" : "sync_bundle_subscription", {
      p_subject_id: input.subjectId,
      p_order_id: input.providerSubscriptionId,
      p_status: input.status,
      p_period_start: input.periodStart,
      p_period_end: input.periodEnd,
      p_event_at: input.eventAt,
      p_grant_export: input.grantExport,
      p_rows: paidPlans[input.annual ? BUNDLE_ANNUAL_PLAN : BUNDLE_PRO_PLAN].rows,
      ...(input.annual ? { p_switch: input.switchFromMonthly === true } : {}),
      p_capacity: BUNDLE_TRACKING_CAPACITY,
    });
    fail(result.error, "Membership subscription could not be synchronized.");
    return result.data === true;
  }

  async syncSubscription(input: {
    providerSubscriptionId: string;
    subjectId: string;
    productKey: ProPlan;
    status: "active" | "canceling" | "canceled" | "past_due";
    periodStart: string | null;
    periodEnd: string | null;
  }): Promise<void> {
    const row = {
      provider: "waffo",
      provider_subscription_id: input.providerSubscriptionId,
      billing_subject_id: input.subjectId,
      product_key: input.productKey,
      status: input.status,
      cancel_at_period_end: input.status === "canceling",
      ...(input.periodStart ? { current_period_start: input.periodStart } : {}),
      ...(input.periodEnd ? { current_period_end: input.periodEnd } : {}),
      updated_at: new Date().toISOString(),
    };
    const inserted = await this.admin.from("subscriptions").insert(row);
    if (!inserted.error) return;
    if (inserted.error.code !== "23505") throw new Error("Subscription state could not be persisted.");
    const existing = await this.admin.from("subscriptions").select("product_key")
      .eq("provider", "waffo")
      .eq("provider_subscription_id", input.providerSubscriptionId)
      .eq("billing_subject_id", input.subjectId)
      .maybeSingle();
    fail(existing.error, "Subscription state could not be loaded.");
    if (!existing.data) throw new Error("Subscription identity conflict.");
    if (existing.data.product_key === "pro_49" && input.productKey === "subscription") {
      throw new Error("Subscription product cannot move back to Legacy Pro.");
    }
    const updated = await this.admin.from("subscriptions").update(row)
      .eq("provider", "waffo")
      .eq("provider_subscription_id", input.providerSubscriptionId)
      .eq("billing_subject_id", input.subjectId)
      .select("id").maybeSingle();
    fail(updated.error, "Subscription state could not be persisted.");
    if (!updated.data) throw new Error("Subscription identity conflict.");
  }

  async getSubscriptionStatus(providerSubscriptionId: string, subjectId: string): Promise<string | null> {
    const result = await this.admin.from("subscriptions").select("status")
      .eq("provider", "waffo").eq("provider_subscription_id", providerSubscriptionId)
      .eq("billing_subject_id", subjectId).maybeSingle();
    fail(result.error, "Subscription state could not be loaded.");
    return result.data?.status ?? null;
  }

  async findCancellableWaffoSubscription(
    subjectId: string,
  ): Promise<CancellableWaffoSubscription> {
    const result = await this.admin.from("subscriptions")
      .select("provider_subscription_id,product_key,status,current_period_start,current_period_end")
      .eq("billing_subject_id", subjectId)
      .eq("provider", "waffo")
      .in("product_key", PRO_PLAN_KEYS)
      .eq("status", "active")
      .limit(2);
    fail(result.error, "Subscription state could not be loaded.");

    const subscriptions = result.data ?? [];
    if (subscriptions.length === 0) throw new NoActiveSubscriptionError();
    if (subscriptions.length > 1) throw new AmbiguousSubscriptionError();

    const subscription = subscriptions[0];
    if (
      typeof subscription.provider_subscription_id !== "string"
      || subscription.provider_subscription_id.trim().length === 0
    ) {
      throw new Error("Subscription state is invalid.");
    }
    return {
      providerSubscriptionId: subscription.provider_subscription_id,
      productKey: subscription.product_key as ProPlan,
      status: "active",
      currentPeriodEnd: subscription.current_period_end ?? null,
      currentPeriodStart: subscription.current_period_start ?? null,
    };
  }

  async findActiveLegacyWaffoSubscription(subjectId: string): Promise<CancellableWaffoSubscription> {
    const result = await this.admin.from("subscriptions")
      .select("provider_subscription_id,product_key,status,current_period_start,current_period_end")
      .eq("billing_subject_id", subjectId).eq("provider", "waffo")
      .in("product_key", PRO_PLAN_KEYS).eq("status", "active").limit(2);
    fail(result.error, "Legacy subscription could not be loaded.");
    if (!result.data?.length) throw new NoActiveSubscriptionError();
    if (result.data.length !== 1) throw new AmbiguousSubscriptionError();
    const item = result.data[0];
    if (item.product_key !== "subscription") throw new NoActiveSubscriptionError();
    if (!item.provider_subscription_id?.startsWith("ORD_")) throw new Error("Legacy subscription identifier is invalid.");
    return {
      providerSubscriptionId: item.provider_subscription_id,
      productKey: "subscription",
      status: "active",
      currentPeriodEnd: item.current_period_end ?? null,
      currentPeriodStart: item.current_period_start ?? null,
    };
  }

  async getWaffoSubscription(providerSubscriptionId: string): Promise<StoredWaffoSubscription | null> {
    const subscription = await this.admin.from("subscriptions")
      .select("billing_subject_id,product_key,status,current_period_start,current_period_end")
      .eq("provider", "waffo").eq("provider_subscription_id", providerSubscriptionId).maybeSingle();
    fail(subscription.error, "Subscription state could not be loaded.");
    if (!subscription.data || !isProPlan(subscription.data.product_key)) return null;
    const order = await this.admin.from("orders").select("id,billing_subject_id")
      .eq("provider", "waffo").eq("provider_order_id", providerSubscriptionId).maybeSingle();
    fail(order.error, "Subscription order could not be loaded.");
    if (!order.data || order.data.billing_subject_id !== subscription.data.billing_subject_id) {
      throw new Error("Subscription order identity conflict.");
    }
    return {
      providerSubscriptionId,
      subjectId: subscription.data.billing_subject_id,
      productKey: subscription.data.product_key,
      status: subscription.data.status as StoredWaffoSubscription["status"],
      periodStart: subscription.data.current_period_start ?? null,
      periodEnd: subscription.data.current_period_end ?? null,
      orderId: order.data.id,
    };
  }

  async createProPlanChangeReference(
    subjectId: string, providerSubscriptionId: string, mode: BillingMode,
    originPeriodStart: string, originPeriodEnd: string,
  ): Promise<string> {
    const expired = await this.admin.from("subscription_plan_changes").update({ status: "expired" })
      .eq("provider_subscription_id", providerSubscriptionId).eq("status", "pending")
      .lt("expires_at", new Date().toISOString());
    fail(expired.error, "Expired plan changes could not be released.");
    const referenceId = await this.createCheckoutReference(subjectId, "pro_49", mode);
    const result = await this.admin.from("subscription_plan_changes").insert({
      checkout_reference_id: referenceId,
      provider_subscription_id: providerSubscriptionId,
      source_product_key: "subscription",
      target_product_key: "pro_49",
      origin_period_start: originPeriodStart,
      origin_period_end: originPeriodEnd,
    });
    if (result.error?.code === "23505") throw new Error("A plan change is already pending.");
    fail(result.error, "Plan change reference could not be persisted.");
    return referenceId;
  }

  async getProPlanChangeReference(referenceId: string, providerSubscriptionId: string): Promise<ProPlanChangeReference | null> {
    const result = await this.admin.from("subscription_plan_changes")
      .select("status,checkout_reference_id,provider_subscription_id,origin_period_start,origin_period_end")
      .eq("checkout_reference_id", referenceId).eq("provider_subscription_id", providerSubscriptionId).maybeSingle();
    fail(result.error, "Plan change reference could not be loaded.");
    if (!result.data) return null;
    const checkout = await this.getCheckoutReference(referenceId);
    if (!checkout || checkout.productKey !== "pro_49") {
      throw new Error("Plan change checkout reference is invalid.");
    }
    return {
      checkoutReferenceId: result.data.checkout_reference_id,
      providerSubscriptionId: result.data.provider_subscription_id,
      subjectId: checkout.billingSubjectId,
      status: result.data.status as ProPlanChangeReference["status"],
      originPeriodStart: result.data.origin_period_start,
      originPeriodEnd: result.data.origin_period_end,
    };
  }

  async markProPlanChange(referenceId: string, status: "completed" | "failed"): Promise<void> {
    const result = await this.admin.from("subscription_plan_changes")
      .update({ status, updated_at: new Date().toISOString() }).eq("checkout_reference_id", referenceId);
    fail(result.error, "Plan change state could not be persisted.");
  }

  async closeLegacySubscriptionPeriod(subjectId: string, providerSubscriptionId: string, newPeriodStart: string): Promise<void> {
    const result = await this.admin.rpc("close_legacy_subscription_period", {
      p_subject_id: subjectId,
      p_provider_subscription_id: providerSubscriptionId,
      p_new_period_start: newPeriodStart,
    });
    fail(result.error, "Legacy subscription period could not be closed.");
  }

  async markCheckoutStatus(referenceId: string, status: "completed" | "failed" | "refunded"): Promise<void> {
    const result = await this.admin.from("checkout_references").update({
      status,
      updated_at: new Date().toISOString(),
    }).eq("id", referenceId);
    fail(result.error, "Checkout state could not be persisted.");
  }

  async recordRefund(subjectId: string, providerOrderId: string, orderId: string, rows: number): Promise<"adjusted" | "existing"> {
    const result = await this.admin.rpc("record_refund_adjustment", {
      p_subject_id: subjectId,
      p_order_id: orderId,
      p_provider_order_id: providerOrderId,
      p_rows: rows,
    });
    fail(result.error, "Refund adjustment could not be persisted.");
    return result.data === true ? "adjusted" : "existing";
  }

  async reserveRows(subjectId: string, requestedRows: number): Promise<RowReservation> {
    const usageId = randomUUID();
    const result = await this.admin.rpc("reserve_export_rows", {
      p_subject_id: subjectId,
      p_requested_rows: requestedRows,
      p_usage_id: usageId,
    });
    fail(result.error, "Export allowance could not be reserved.");
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as {
      reserved_rows: number;
      remaining_rows: number;
    } | null;
    return { usageId, reservedRows: row?.reserved_rows ?? 0, remainingRows: row?.remaining_rows ?? 0 };
  }

  async settleRows(usageId: string, actualRows: number): Promise<void> {
    const result = await this.admin.rpc("settle_export_rows", { p_usage_id: usageId, p_actual_rows: actualRows });
    if (result.error || result.data !== true) throw new Error("Export allowance could not be settled.");
  }

  async releaseRows(usageId: string): Promise<void> {
    const result = await this.admin.rpc("release_export_rows", { p_usage_id: usageId });
    fail(result.error, "Export allowance could not be released.");
  }

  async getStatus(subjectId: string): Promise<BillingStatus> {
    await this.ensureBillingSubject(subjectId);
    const now = Date.now();
    const [grants, balance, subscriptions, checkouts] = await Promise.all([
      this.admin.from("entitlement_grants").select("plan,rows_total,billing_period_start,billing_period_end,created_at").eq("billing_subject_id", subjectId).order("created_at", { ascending: true }),
      this.admin.rpc("billing_row_balance", { p_subject_id: subjectId }),
      this.admin.from("subscriptions").select("product_key,status,current_period_end,updated_at").eq("billing_subject_id", subjectId).eq("provider", "waffo").in("product_key", PRO_PLAN_KEYS).order("updated_at", { ascending: false }),
      this.admin.from("checkout_references").select("status,expires_at").eq("billing_subject_id", subjectId).in("status", ["pending", "completed"]),
    ]);
    for (const result of [grants, balance, subscriptions, checkouts]) fail(result.error, "Billing status could not be loaded.");
    const validGrants = (grants.data ?? []).filter((grant) =>
      (!grant.billing_period_start || new Date(grant.billing_period_start).getTime() <= now)
      && (!grant.billing_period_end || new Date(grant.billing_period_end).getTime() > now));
    const rowBalance = (Array.isArray(balance.data) ? balance.data[0] : balance.data) as {
      total_rows: number;
      remaining_rows: number;
    } | null;
    if (!rowBalance) throw new Error("Billing balance returned no result.");
    const totalRows = rowBalance.total_rows;
    const paid = [...validGrants].reverse().find((grant) => isPaidPlan(grant.plan));
    const trial = validGrants.find((grant) => grant.plan === "export_trial");
    const subscriptionRows = subscriptions.data ?? [];
    const currentSubscriptions = subscriptionRows.filter((entry) =>
      entry.status === "active" || entry.status === "past_due"
      || (entry.status === "canceling" && (!entry.current_period_end || Date.parse(entry.current_period_end) > now)));
    const subscription = currentSubscriptions.length === 1 ? currentSubscriptions[0]
      : subscriptionRows.length === 1 ? subscriptionRows[0] : null;
    const activeSubscriptionPlan = subscription && (subscription.status === "active" || subscription.status === "canceling")
      && isProPlan(subscription.product_key) && validGrants.some((grant) =>
        grant.plan === (isBundlePlan(subscription.product_key) ? "pro_49" : subscription.product_key))
      ? subscription.product_key : null;
    const checkoutRows = checkouts.data ?? [];
    return {
      plan: (activeSubscriptionPlan ?? paid?.plan ?? "free") as BillingStatus["plan"],
      subscriptionStatus: (subscription?.status as BillingStatus["subscriptionStatus"]) ?? null,
      subscriptionProductKey: isProPlan(subscription?.product_key) ? subscription.product_key : null,
      remainingRows: rowBalance.remaining_rows,
      totalRows,
      ...(trial ? { secondExportTrialExpiresAt: trial.billing_period_end } : {}),
      billingPeriodEnd: subscription?.current_period_end ?? null,
      paymentConfirmed: checkoutRows.some((checkout) => checkout.status === "completed"),
      paymentProcessing: checkoutRows.some((checkout) =>
        checkout.status === "pending" && new Date(checkout.expires_at).getTime() > now),
    };
  }
}

export type BillingStore = Pick<SupabaseBillingStore,
  | "ensureBillingSubject"
  | "resolveCanonicalSubject"
  | "findBillingCustomerByEmailHmac"
  | "findOrCreateBillingCustomer"
  | "observeBuyerIdentity"
  | "mergeBillingSubject"
  | "verifyAndMergeBillingSubject"
  | "createCheckoutReference"
  | "postponeAnnualCheckout"
  | "attachCheckoutSession"
  | "getCheckoutReference"
  | "beginPaymentEvent"
  | "markPaymentEvent"
  | "recordOrder"
  | "insertGrant"
  | "syncSubscription"
  | "syncBundleSubscription"
  | "getSubscriptionStatus"
  | "findCancellableWaffoSubscription"
  | "findActiveLegacyWaffoSubscription"
  | "getWaffoSubscription"
  | "createProPlanChangeReference"
  | "getProPlanChangeReference"
  | "markProPlanChange"
  | "closeLegacySubscriptionPeriod"
  | "markCheckoutStatus"
  | "recordRefund"
  | "reserveRows"
  | "settleRows"
  | "releaseRows"
  | "getStatus"
>;

export function getBillingStore(): SupabaseBillingStore {
  return new SupabaseBillingStore();
}
