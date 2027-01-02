import { reportPayment as reportCapturedPayment } from "@/lib/pvuv/server";
import "server-only";

import { WebhookEventType } from "@waffo/pancake-ts";

import { getBillingStore, type BillingStore } from "@/lib/billing/store";
import { oneTimeGrantPeriod } from "@/lib/billing/one-time-expiry";
import { createEmailIdentityHmac } from "@/lib/billing/customer-identity";
import type { CheckoutReference } from "@/lib/billing/types";
import {
  BUNDLE_ANNUAL_PLAN,
  BUNDLE_PRO_PLAN,
  isBundlePlan,
  isProPlan,
  paidPlans,
  trackingPlans,
  type PaidPlan,
  type ProPlan,
  type PurchasablePlan,
  type TrackingPaidPlan,
} from "@/lib/pricing";
import { getTrackingStore, type TrackingStore } from "@/lib/tracking/store";
import type { StoredTrackingSubscription } from "@/lib/tracking/types";
import { getWaffoStoreId } from "@/lib/waffo/config";
import { extractWaffoBuyerEmail } from "@/lib/waffo/buyer-identity";
import { recognizeWaffoPurchase, type VerifiedWaffoEvent } from "@/lib/waffo/webhook";

export type WaffoFulfillmentResult =
  | "duplicate"
  | "granted"
  | "existing"
  | "ignored"
  | "recorded"
  | "synchronized"
  | "refunded";

function required(value: string | undefined, label: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new Error(`Verified Waffo ${label} is missing.`);
  return normalized;
}

function period(event: VerifiedWaffoEvent, expected: "monthly" | "yearly" = "monthly"): { start: string; end: string } {
  if (event.data.billingPeriod !== expected) throw new Error("Verified Waffo billing period is invalid.");
  const start = new Date(required(event.data.currentPeriodStart, "period start"));
  const end = new Date(required(event.data.currentPeriodEnd, "period end"));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error("Verified Waffo period is invalid.");
  }
  return { start: start.toISOString(), end: end.toISOString() };
}

function trackingPeriod(
  event: VerifiedWaffoEvent,
  expected: "weekly" | "monthly" | "yearly",
): { start: string; end: string } {
  if (event.data.billingPeriod !== expected) throw new Error("Verified Waffo Tracking billing period is invalid.");
  const start = new Date(required(event.data.currentPeriodStart, "period start"));
  const end = new Date(required(event.data.currentPeriodEnd, "period end"));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error("Verified Waffo Tracking period is invalid.");
  }
  return { start: start.toISOString(), end: end.toISOString() };
}

function subscriptionStatus(eventType: string, orderStatus?: string) {
  if (eventType === WebhookEventType.SubscriptionCanceling && orderStatus === "canceling") return "canceling" as const;
  if (eventType === WebhookEventType.SubscriptionCanceled && orderStatus === "canceled") return "canceled" as const;
  if (eventType === WebhookEventType.SubscriptionPastDue && orderStatus === "past_due") return "past_due" as const;
  if (eventType === WebhookEventType.SubscriptionUncanceled && orderStatus === "active") return "active" as const;
  throw new Error("Verified Waffo subscription state does not match the event.");
}

async function trustedCheckout(
  event: VerifiedWaffoEvent,
  plan: PaidPlan,
  store: BillingStore,
): Promise<CheckoutReference> {
  const metadata = event.data.orderMetadata;
  const checkoutRef = required(metadata?.checkoutRef, "checkout reference");
  if (metadata?.integration !== "igfollowerexporter" || metadata.environment !== event.mode) {
    throw new Error("Verified Waffo metadata does not match this integration.");
  }
  if (event.data.orderMerchantExternalId !== checkoutRef) {
    throw new Error("Verified Waffo checkout reference does not match the order.");
  }
  const checkout = await store.getCheckoutReference(checkoutRef);
  if (!checkout || checkout.mode !== event.mode || checkout.productKey !== plan) {
    throw new Error("Verified Waffo checkout reference is not trusted.");
  }
  if (event.data.currency.toUpperCase() !== "USD") {
    throw new Error("Verified Waffo currency does not match the catalog.");
  }
  // if (
  //   (event.eventType === WebhookEventType.OrderCompleted
  //     || event.eventType === WebhookEventType.SubscriptionActivated
  //     || event.eventType === WebhookEventType.SubscriptionPaymentSucceeded)
  //   && Number(event.data.amount) !== paidPlans[plan].price
  // ) {
  //   throw new Error("Verified Waffo amount does not match the catalog.");
  // }
  const amount = Number(event.data.amount);
  const allowTestAmount =
    process.env.WAFFO_ALLOW_TEST_AMOUNT === "true";

  if (
    event.eventType === WebhookEventType.OrderCompleted
    && amount !== paidPlans[plan].price
    && !allowTestAmount
  ) {
    throw new Error("Verified Waffo amount does not match the catalog.");
  }
  return checkout;
}

function bundleActivationAmount(event: VerifiedWaffoEvent, plan: typeof BUNDLE_PRO_PLAN | typeof BUNDLE_ANNUAL_PLAN): string {
  const { planPrice, total: legacyTotal, subtotal: legacySubtotal, amount, paymentStatus } = event.data;
  const total = planPrice === undefined ? (legacyTotal ?? amount) : planPrice?.total;
  const subtotal = planPrice === undefined ? legacySubtotal : planPrice?.subtotal;
  const catalogPrice = paidPlans[plan].price;
  const isMoney = (value: unknown): value is string =>
    typeof value === "string" && /^\d+(?:\.\d{1,2})?$/.test(value);

  if (!isMoney(total) || (subtotal !== undefined && !isMoney(subtotal))
    || (Number(total) !== catalogPrice && Number(subtotal) !== catalogPrice)
    || (paymentStatus && paymentStatus !== "succeeded")) {
    throw new Error("Verified membership payment does not match the catalog.");
  }
  return total;
}

async function trustedTrackingCheckout(
  event: VerifiedWaffoEvent,
  plan: TrackingPaidPlan,
  store: BillingStore,
): Promise<CheckoutReference> {
  const metadata = event.data.orderMetadata;
  const checkoutRef = required(metadata?.checkoutRef, "checkout reference");
  if (metadata?.integration !== "igfollowerexporter" || metadata.environment !== event.mode
    || event.data.orderMerchantExternalId !== checkoutRef) {
    throw new Error("Verified Waffo Tracking checkout reference is not trusted.");
  }
  const checkout = await store.getCheckoutReference(checkoutRef);
  if (!checkout || checkout.mode !== event.mode || checkout.productKey !== plan) {
    throw new Error("Verified Waffo Tracking checkout reference is not trusted.");
  }
  if (event.data.currency.toUpperCase() !== "USD") throw new Error("Verified Waffo currency does not match the catalog.");
  return checkout;
}

async function fulfillTrackingSubscription(
  event: VerifiedWaffoEvent,
  purchase: Extract<ReturnType<typeof recognizeWaffoPurchase>, { productLine: "tracking" }> | null,
  existing: StoredTrackingSubscription | null,
  store: BillingStore,
  trackingStore: TrackingStore,
  environment?: Readonly<Record<string, string | undefined>>,
  analytics = false,
): Promise<{ result: WaffoFulfillmentResult; plan: TrackingPaidPlan | null }> {
  const reportPayment: typeof reportCapturedPayment = (...args) => analytics ? reportCapturedPayment(...args) : Promise.resolve();
  const initial = event.eventType === WebhookEventType.SubscriptionActivated;
  if (initial && !purchase) return { result: "ignored", plan: null };
  const checkout = initial && purchase ? await trustedTrackingCheckout(event, purchase.plan, store) : null;
  if (!checkout && !existing) throw new Error("Verified Tracking subscription has no trusted local order.");
  if (checkout && existing && checkout.billingSubjectId !== existing.subjectId) {
    throw new Error("Verified Tracking checkout subject does not match the subscription.");
  }
  const subjectId = checkout?.billingSubjectId ?? existing!.subjectId;
  const plan = purchase?.plan ?? existing!.productKey;
  const definition = trackingPlans[plan];
  if (definition.billing === "free") throw new Error("Verified Waffo Tracking plan is invalid.");
  const claim = await store.beginPaymentEvent({
    eventId: event.id,
    eventType: event.eventType,
    mode: event.mode,
    providerOrderId: event.data.orderId,
    normalizedPayload: normalizedAudit(event, plan),
  });
  if (!claim.claimed || !claim.claimToken) { if (claim.status === "processed") await reportPayment(event, subjectId, plan); return { result: "duplicate", plan }; }

  try {
    if (initial) {
      if (event.data.orderStatus !== "active") throw new Error("Verified Tracking subscription is not active.");
      await store.recordOrder({
        providerOrderId: event.data.orderId,
        checkout: checkout!,
        plan,
        billingType: definition.billing,
        status: event.data.orderStatus,
        currency: event.data.currency.toUpperCase(),
        amount: event.data.amount,
      });
    }
    const activeEvent = initial
      || event.eventType === WebhookEventType.SubscriptionPaymentSucceeded
      || event.eventType === WebhookEventType.SubscriptionRenewed
      || event.eventType === WebhookEventType.SubscriptionRecovered;
    const nextStatus = activeEvent ? "active" as const : subscriptionStatus(event.eventType, event.data.orderStatus);
    const hasPeriod = Boolean(event.data.currentPeriodStart && event.data.currentPeriodEnd);
    const billingPeriod = hasPeriod ? trackingPeriod(event, definition.billing) : {
      start: existing?.periodStart ?? null,
      end: existing?.periodEnd ?? null,
    };
    if (activeEvent && (!billingPeriod.start || !billingPeriod.end)) {
      throw new Error("Verified Waffo Tracking period is missing.");
    }
    await trackingStore.syncSubscription({
      providerSubscriptionId: event.data.orderId,
      subjectId,
      productKey: plan,
      status: nextStatus,
      periodStart: billingPeriod.start,
      periodEnd: billingPeriod.end,
    });
    const result = await trackingStore.syncEntitlement({
      subjectId,
      plan,
      status: nextStatus,
      providerSubscriptionId: event.data.orderId,
      periodStart: billingPeriod.start,
      periodEnd: billingPeriod.end,
    });
    if (checkout) await store.markCheckoutStatus(checkout.id, "completed");

    const buyerEmail = extractWaffoBuyerEmail(event);
    if (buyerEmail) {
      const emailIdentityHmac = environment
        ? createEmailIdentityHmac(buyerEmail, environment.BILLING_IDENTITY_HMAC_SECRET ?? "")
        : createEmailIdentityHmac(buyerEmail);
      await store.observeBuyerIdentity({ subjectId, emailIdentityHmac, providerOrderId: event.data.orderId });
    }
    await store.markPaymentEvent(event.id, claim.claimToken, "processed");
    await reportPayment(event, subjectId, plan);
    return { result: activeEvent ? result : "synchronized", plan };
  } catch (error) {
    await store.markPaymentEvent(event.id, claim.claimToken, "failed", "FULFILLMENT_FAILED");
    throw error;
  }
}

function normalizedAudit(event: VerifiedWaffoEvent, plan: PurchasablePlan) {
  return {
    plan,
    storeId: event.storeId,
    orderStatus: event.data.orderStatus ?? null,
    paymentStatus: event.data.paymentStatus ?? null,
    currentPeriodStart: event.data.currentPeriodStart ?? null,
    currentPeriodEnd: event.data.currentPeriodEnd ?? null,
    refundStatus: event.data.refundStatus ?? null,
  };
}

export async function fulfillVerifiedWaffoEvent(
  event: VerifiedWaffoEvent,
  options: {
    environment?: Readonly<Record<string, string | undefined>>;
    reportAnalytics?: boolean;
    store?: BillingStore;
    trackingStore?: TrackingStore;
  } = {},
): Promise<{ result: WaffoFulfillmentResult; plan: PurchasablePlan | null }> {
  const reportPayment: typeof reportCapturedPayment = (...args) => options.reportAnalytics ? reportCapturedPayment(...args) : Promise.resolve();
  if (event.storeId !== getWaffoStoreId(options.environment)) {
    throw new Error("Verified Waffo event belongs to a different store.");
  }

  const supported = new Set<string>([
    WebhookEventType.OrderCompleted,
    WebhookEventType.SubscriptionActivated,
    WebhookEventType.SubscriptionPaymentSucceeded,
    WebhookEventType.SubscriptionRenewed,
    WebhookEventType.SubscriptionRecovered,
    WebhookEventType.SubscriptionPlanChanged,
    WebhookEventType.SubscriptionPlanChangeScheduled,
    WebhookEventType.SubscriptionPlanChangeFailed,
    WebhookEventType.SubscriptionCanceling,
    WebhookEventType.SubscriptionUncanceled,
    WebhookEventType.SubscriptionCanceled,
    WebhookEventType.SubscriptionPastDue,
    WebhookEventType.RefundSucceeded,
    WebhookEventType.RefundFailed,
  ]);
  if (!supported.has(event.eventType)) return { result: "ignored", plan: null };

  const store = options.store ?? getBillingStore();
  const planChangeEvent = event.eventType === WebhookEventType.SubscriptionPlanChanged
    || event.eventType === WebhookEventType.SubscriptionPlanChangeScheduled
    || event.eventType === WebhookEventType.SubscriptionPlanChangeFailed;
  const initialEvent = event.eventType === WebhookEventType.OrderCompleted
    || event.eventType === WebhookEventType.SubscriptionActivated
    || event.eventType === WebhookEventType.RefundSucceeded
    || event.eventType === WebhookEventType.RefundFailed;
  const recognizedPurchase = initialEvent || planChangeEvent
    ? recognizeWaffoPurchase(event, options.environment)
    : null;
  const existingSubscription = await store.getWaffoSubscription(event.data.orderId);
  const shouldCheckTracking = recognizedPurchase?.productLine === "tracking"
    || (!recognizedPurchase && !existingSubscription);
  const trackingStore = shouldCheckTracking ? (options.trackingStore ?? getTrackingStore()) : null;
  const existingTracking = trackingStore
    ? await trackingStore.getWaffoSubscription(event.data.orderId)
    : null;
  if (recognizedPurchase?.productLine === "tracking" || existingTracking) {
    return fulfillTrackingSubscription(
      event,
      recognizedPurchase?.productLine === "tracking" ? recognizedPurchase : null,
      existingTracking,
      store,
      trackingStore!,
      options.environment,
      options.reportAnalytics,
    );
  }
  const purchase = recognizedPurchase?.productLine === "export" ? recognizedPurchase : null;
  if (planChangeEvent && !purchase) throw new Error("Verified plan change target product is unrecognized.");
  if (existingSubscription && purchase && (isBundlePlan(existingSubscription.productKey) || isBundlePlan(purchase.plan))
    && existingSubscription.productKey !== purchase.plan) {
    throw new Error("Verified membership cannot replace another subscription product.");
  }
  if (initialEvent && !purchase) return { result: "ignored", plan: null };
  const metadata = event.data.orderMetadata;
  const annualChange = planChangeEvent && purchase?.plan === BUNDLE_ANNUAL_PLAN;
  const changeRefId = planChangeEvent && !annualChange ? required(metadata?.checkoutRef, "plan-change reference") : null;
  const change = changeRefId ? await store.getProPlanChangeReference(changeRefId, event.data.orderId) : null;
  if (planChangeEvent && !annualChange && (
    !change || purchase?.plan !== "pro_49" || metadata?.sourcePlan !== "subscription"
    || metadata.targetPlan !== "pro_49" || metadata.integration !== "igfollowerexporter"
    || metadata.environment !== event.mode
  )) throw new Error("Verified plan change does not match a trusted reference.");
  const checkout = (initialEvent || annualChange) && purchase ? await trustedCheckout(event, purchase.plan, store) : null;
  if (annualChange && (!checkout?.annualSwitchFrom || metadata?.sourcePlan !== BUNDLE_PRO_PLAN)) {
    throw new Error("Verified annual membership switch has no trusted monthly checkout.");
  }
  if (checkout?.annualSwitchFrom && event.eventType === WebhookEventType.SubscriptionActivated) {
    throw new Error("Annual membership switch requires a completed plan change.");
  }
  const membershipAmount = isBundlePlan(purchase?.plan) && event.eventType === WebhookEventType.SubscriptionActivated
    ? bundleActivationAmount(event, purchase.plan) : undefined;
  const annualSwitchCompleted = annualChange && event.eventType === WebhookEventType.SubscriptionPlanChanged;
  const annualSwitchCharge = annualSwitchCompleted ? event.data.planChange?.chargedAmount : undefined;
  if (annualSwitchCompleted && (typeof annualSwitchCharge !== "string"
    || !/^\d+(?:\.\d{1,2})?$/.test(annualSwitchCharge) || event.data.orderStatus !== "active")) {
    throw new Error("Verified annual membership switch has no confirmed charge.");
  }
  if (!checkout && !existingSubscription) throw new Error("Verified subscription has no trusted local order.");
  if (checkout && existingSubscription && checkout.billingSubjectId !== existingSubscription.subjectId) {
    throw new Error("Verified checkout subject does not match the subscription.");
  }
  if (change && existingSubscription && change.subjectId !== existingSubscription.subjectId) {
    throw new Error("Verified plan change subject does not match the subscription.");
  }
  const subjectId = checkout?.billingSubjectId ?? existingSubscription!.subjectId;
  const effectivePlan: PaidPlan = purchase?.plan ?? existingSubscription!.productKey;
  const buyerEmail = extractWaffoBuyerEmail(event);
  const emailIdentityHmac = buyerEmail
    ? options.environment
      ? createEmailIdentityHmac(
          buyerEmail,
          options.environment.BILLING_IDENTITY_HMAC_SECRET ?? "",
        )
      : createEmailIdentityHmac(buyerEmail)
    : null;
  const claim = await store.beginPaymentEvent({
    eventId: event.id,
    eventType: event.eventType,
    mode: event.mode,
    providerOrderId: event.data.orderId,
    normalizedPayload: normalizedAudit(event, effectivePlan),
  });
  if (!claim.claimed || !claim.claimToken) { if (claim.status === "processed") await reportPayment(event, subjectId, effectivePlan); return { result: "duplicate", plan: effectivePlan }; }

  try {
    if (annualChange && !annualSwitchCompleted) {
      if (event.eventType === WebhookEventType.SubscriptionPlanChangeScheduled) {
        const effectiveAt = event.data.planChange?.effectiveDate;
        if (typeof effectiveAt !== "string" || !Number.isFinite(Date.parse(effectiveAt))
          || Date.parse(effectiveAt) < Date.parse(event.timestamp) || event.data.orderStatus !== "pending") {
          throw new Error("Verified annual membership switch date is invalid.");
        }
        await store.postponeAnnualCheckout(checkout!.id, effectiveAt);
      } else if (checkout?.status === "pending") {
        await store.markCheckoutStatus(checkout.id, "failed");
      }
      await store.markPaymentEvent(event.id, claim.claimToken, "processed");
      return { result: "recorded", plan: effectivePlan };
    }

    const orderId = checkout && purchase ? await store.recordOrder({
      providerOrderId: event.data.orderId,
      checkout,
      plan: purchase.plan,
      billingType: purchase.billing,
      status: event.eventType === WebhookEventType.RefundSucceeded ? "refunded" : (event.data.orderStatus ?? event.eventType),
      currency: event.data.currency.toUpperCase(),
      amount: typeof annualSwitchCharge === "string" ? annualSwitchCharge : membershipAmount ?? event.data.amount,
    }) : existingSubscription!.orderId;
    let result: WaffoFulfillmentResult = "recorded";

    if (isBundlePlan(effectivePlan) && event.eventType === WebhookEventType.OrderCompleted) {
      throw new Error("Membership requires a subscription activation.");
    } else if (isBundlePlan(effectivePlan) && (!planChangeEvent || annualSwitchCompleted)
      && event.eventType !== WebhookEventType.SubscriptionPaymentSucceeded
      && event.eventType !== WebhookEventType.RefundSucceeded && event.eventType !== WebhookEventType.RefundFailed) {
      const activating = event.eventType === WebhookEventType.SubscriptionActivated || annualSwitchCompleted;
      const grantExport = activating || event.eventType === WebhookEventType.SubscriptionRenewed
        || event.eventType === WebhookEventType.SubscriptionRecovered;
      if (grantExport && event.data.orderStatus !== "active") {
        throw new Error("Verified membership subscription is not active.");
      }
      const annual = effectivePlan === BUNDLE_ANNUAL_PLAN;
      const billingPeriod = grantExport ? period(event, annual ? "yearly" : "monthly") : null;
      const granted = await store.syncBundleSubscription({
        providerSubscriptionId: event.data.orderId,
        subjectId,
        status: grantExport ? "active" : subscriptionStatus(event.eventType, event.data.orderStatus),
        periodStart: billingPeriod?.start ?? null,
        periodEnd: billingPeriod?.end ?? null,
        eventAt: event.timestamp,
        grantExport,
        ...(annual ? { annual, switchFromMonthly: annualSwitchCompleted } : {}),
      });
      if (activating) await store.markCheckoutStatus(checkout!.id, "completed");
      result = grantExport ? (granted ? "granted" : "existing") : "synchronized";
    } else if (event.eventType === WebhookEventType.OrderCompleted) {
      if (purchase?.billing !== "one_time" || event.data.orderStatus !== "completed" || event.data.paymentStatus !== "succeeded") {
        throw new Error("Verified Waffo order is not a completed one-time payment.");
      }
      const grantPeriod = oneTimeGrantPeriod(
        event.data.orderMetadata?.oneTimeExpiryPolicy,
        event.data.paymentDate ?? event.timestamp,
      );
      result = await store.insertGrant({
        subjectId,
        plan: effectivePlan,
        rows: paidPlans[effectivePlan].rows,
        grantKey: `order:${event.data.orderId}`,
        orderId,
        ...(grantPeriod ?? {}),
      });
      await store.markCheckoutStatus(checkout!.id, "completed");
    } else if (event.eventType === WebhookEventType.SubscriptionActivated) {
      if (!isProPlan(effectivePlan) || purchase?.billing !== "monthly" || event.data.orderStatus !== "active") {
        throw new Error("Verified Waffo subscription event has the wrong product.");
      }
      if (existingSubscription?.productKey === "pro_49" && effectivePlan === "subscription") {
        throw new Error("Legacy activation cannot replace an upgraded subscription.");
      }
      const billingPeriod = period(event);
      await store.syncSubscription({
        providerSubscriptionId: event.data.orderId,
        subjectId,
        productKey: effectivePlan,
        status: "active",
        periodStart: billingPeriod.start,
        periodEnd: billingPeriod.end,
      });
      result = await store.insertGrant({
        subjectId,
        plan: effectivePlan,
        rows: paidPlans[effectivePlan].rows,
        grantKey: `subscription:${event.data.orderId}:${billingPeriod.start}`,
        orderId,
        periodStart: billingPeriod.start,
        periodEnd: billingPeriod.end,
      });
      await store.markCheckoutStatus(checkout!.id, "completed");
    } else if (event.eventType === WebhookEventType.SubscriptionRenewed
      || event.eventType === WebhookEventType.SubscriptionRecovered) {
      if (!existingSubscription || existingSubscription.status === "canceled" || event.data.orderStatus !== "active") {
        throw new Error("Verified Waffo renewal has no active subscription.");
      }
      const billingPeriod = period(event);
      const alreadyCurrentPeriod = event.eventType === WebhookEventType.SubscriptionRenewed
        && existingSubscription.periodStart !== null
        && new Date(existingSubscription.periodStart).toISOString() === billingPeriod.start;
      result = alreadyCurrentPeriod
        ? "existing"
        : await store.insertGrant({
            subjectId, plan: effectivePlan, rows: paidPlans[effectivePlan].rows,
            grantKey: `subscription:${event.data.orderId}:${billingPeriod.start}`,
            orderId, periodStart: billingPeriod.start, periodEnd: billingPeriod.end,
          });
      await store.syncSubscription({
        providerSubscriptionId: event.data.orderId, subjectId, productKey: effectivePlan as ProPlan,
        status: "active", periodStart: billingPeriod.start, periodEnd: billingPeriod.end,
      });
    } else if (event.eventType === WebhookEventType.SubscriptionPlanChanged) {
      if (!change || (change.status !== "pending" && change.status !== "completed")
        || !existingSubscription || existingSubscription.status !== "active"
        || (existingSubscription.productKey !== "subscription" && existingSubscription.productKey !== "pro_49")
        || event.data.orderStatus !== "active") {
        throw new Error("Verified Waffo plan change is not eligible.");
      }
      const billingPeriod = period(event);
      const samePeriod = billingPeriod.start === new Date(change.originPeriodStart).toISOString();
      if (samePeriod && billingPeriod.end !== new Date(change.originPeriodEnd).toISOString()) {
        throw new Error("Plan change altered the current period end unexpectedly.");
      }
      if (!samePeriod && billingPeriod.start <= new Date(change.originPeriodStart).toISOString()) {
        throw new Error("Plan change period moved backwards.");
      }
      if (!samePeriod) await store.closeLegacySubscriptionPeriod(subjectId, event.data.orderId, billingPeriod.start);
      const rows = samePeriod ? paidPlans.pro_49.rows - paidPlans.subscription.rows : paidPlans.pro_49.rows;
      result = await store.insertGrant({
        subjectId, plan: "pro_49", rows,
        grantKey: `subscription-change:${event.data.orderId}:pro_49:${billingPeriod.start}`,
        orderId, periodStart: billingPeriod.start, periodEnd: billingPeriod.end,
      });
      await store.syncSubscription({
        providerSubscriptionId: event.data.orderId, subjectId, productKey: "pro_49",
        status: "active", periodStart: billingPeriod.start, periodEnd: billingPeriod.end,
      });
      await store.markProPlanChange(change.checkoutReferenceId, "completed");
      await store.markCheckoutStatus(change.checkoutReferenceId, "completed");
    } else if (event.eventType === WebhookEventType.SubscriptionPlanChangeFailed) {
      if (!change) throw new Error("Plan change failure is not correlated.");
      if (change.status === "pending") {
        await store.markProPlanChange(change.checkoutReferenceId, "failed");
        await store.markCheckoutStatus(change.checkoutReferenceId, "failed");
      }
      result = "recorded";
    } else if (event.eventType === WebhookEventType.SubscriptionPlanChangeScheduled) {
      if (!change) throw new Error("Scheduled plan change is not correlated.");
      result = "recorded";
    } else if (event.eventType === WebhookEventType.RefundSucceeded) {
      if (event.data.refundStatus !== "succeeded") throw new Error("Verified Waffo refund is not successful.");
      if (purchase?.billing === "one_time") {
        await store.recordRefund(
          subjectId,
          event.data.orderId,
          orderId,
          paidPlans[effectivePlan].rows,
        );
      }
      await store.markCheckoutStatus(checkout!.id, "refunded");
      result = "refunded";
    } else if (event.eventType === WebhookEventType.RefundFailed) {
      if (event.data.refundStatus !== "failed") throw new Error("Verified Waffo refund failure is invalid.");
      result = "recorded";
    } else if (event.eventType !== WebhookEventType.SubscriptionPaymentSucceeded) {
      if (!existingSubscription || !isProPlan(effectivePlan)) throw new Error("Subscription state event has no trusted subscription.");
      const hasPeriod = event.data.currentPeriodStart && event.data.currentPeriodEnd;
      const billingPeriod = hasPeriod ? period(event) : null;
      await store.syncSubscription({
        providerSubscriptionId: event.data.orderId,
        subjectId,
        productKey: effectivePlan,
        status: subscriptionStatus(event.eventType, event.data.orderStatus),
        periodStart: billingPeriod?.start ?? null,
        periodEnd: billingPeriod?.end ?? null,
      });
      result = "synchronized";
    }

    if (emailIdentityHmac) {
      await store.observeBuyerIdentity({
        subjectId,
        emailIdentityHmac,
        providerOrderId: event.data.orderId,
      });
    }

    await store.markPaymentEvent(event.id, claim.claimToken, "processed");
    await reportPayment(event, subjectId, effectivePlan);
    return { result, plan: effectivePlan };
  } catch (error) {
    await store.markPaymentEvent(event.id, claim.claimToken, "failed", "FULFILLMENT_FAILED");
    throw error;
  }
}
