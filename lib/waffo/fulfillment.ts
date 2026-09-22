import "server-only";

import { WebhookEventType } from "@waffo/pancake-ts";

import { getBillingStore, type BillingStore } from "@/lib/billing/store";
import { oneTimeGrantPeriod } from "@/lib/billing/one-time-expiry";
import { createEmailIdentityHmac } from "@/lib/billing/customer-identity";
import type { CheckoutReference } from "@/lib/billing/types";
import { paidPlans, type PaidPlan } from "@/lib/pricing";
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

function period(event: VerifiedWaffoEvent): { start: string; end: string } {
  if (event.data.billingPeriod !== "monthly") throw new Error("Verified Waffo billing period is invalid.");
  const start = new Date(required(event.data.currentPeriodStart, "period start"));
  const end = new Date(required(event.data.currentPeriodEnd, "period end"));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error("Verified Waffo period is invalid.");
  }
  return { start: start.toISOString(), end: end.toISOString() };
}

function subscriptionStatus(eventType: string, orderStatus?: string) {
  if (eventType === WebhookEventType.SubscriptionCanceling && orderStatus === "canceling") return "canceling" as const;
  if (eventType === WebhookEventType.SubscriptionCanceled && orderStatus === "canceled") return "canceled" as const;
  if (eventType === WebhookEventType.SubscriptionPastDue && orderStatus === "past_due") return "past_due" as const;
  if (eventType === WebhookEventType.SubscriptionUncanceled && orderStatus === "active") return "active" as const;
  if (eventType === WebhookEventType.SubscriptionUpdated) {
    if (orderStatus === "active" || orderStatus === "canceling" || orderStatus === "canceled" || orderStatus === "past_due") return orderStatus;
  }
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
    (event.eventType === WebhookEventType.OrderCompleted
      || event.eventType === WebhookEventType.SubscriptionActivated
      || event.eventType === WebhookEventType.SubscriptionPaymentSucceeded)
    && amount !== paidPlans[plan].price
    && !allowTestAmount
  ) {
    throw new Error("Verified Waffo amount does not match the catalog.");
  }
  return checkout;
}

function normalizedAudit(event: VerifiedWaffoEvent, plan: PaidPlan) {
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
    store?: BillingStore;
  } = {},
): Promise<{ result: WaffoFulfillmentResult; plan: PaidPlan | null }> {
  const purchase = recognizeWaffoPurchase(event, options.environment);
  if (!purchase) return { result: "ignored", plan: null };
  if (event.storeId !== getWaffoStoreId(options.environment)) {
    throw new Error("Verified Waffo event belongs to a different store.");
  }

  const supported = new Set<string>([
    WebhookEventType.OrderCompleted,
    WebhookEventType.SubscriptionActivated,
    WebhookEventType.SubscriptionPaymentSucceeded,
    WebhookEventType.SubscriptionCanceling,
    WebhookEventType.SubscriptionUncanceled,
    WebhookEventType.SubscriptionUpdated,
    WebhookEventType.SubscriptionCanceled,
    WebhookEventType.SubscriptionPastDue,
    WebhookEventType.RefundSucceeded,
    WebhookEventType.RefundFailed,
  ]);
  if (!supported.has(event.eventType)) return { result: "ignored", plan: purchase.plan };

  const store = options.store ?? getBillingStore();
  const checkout = await trustedCheckout(event, purchase.plan, store);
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
    normalizedPayload: normalizedAudit(event, purchase.plan),
  });
  if (!claim.claimed || !claim.claimToken) return { result: "duplicate", plan: purchase.plan };

  try {
    const orderId = await store.recordOrder({
      providerOrderId: event.data.orderId,
      checkout,
      plan: purchase.plan,
      billingType: purchase.billing,
      status: event.eventType === WebhookEventType.RefundSucceeded
        ? "refunded"
        : (event.data.orderStatus ?? event.eventType),
      currency: event.data.currency.toUpperCase(),
      amount: event.data.amount,
    });
    let result: WaffoFulfillmentResult = "recorded";

    if (event.eventType === WebhookEventType.OrderCompleted) {
      if (purchase.billing !== "one_time" || event.data.orderStatus !== "completed" || event.data.paymentStatus !== "succeeded") {
        throw new Error("Verified Waffo order is not a completed one-time payment.");
      }
      const grantPeriod = oneTimeGrantPeriod(
        event.data.orderMetadata?.oneTimeExpiryPolicy,
        event.data.paymentDate ?? event.timestamp,
      );
      result = await store.insertGrant({
        subjectId: checkout.billingSubjectId,
        plan: purchase.plan,
        rows: paidPlans[purchase.plan].rows,
        grantKey: `order:${event.data.orderId}`,
        orderId,
        ...(grantPeriod ?? {}),
      });
      await store.markCheckoutStatus(checkout.id, "completed");
    } else if (
      event.eventType === WebhookEventType.SubscriptionActivated
      || event.eventType === WebhookEventType.SubscriptionPaymentSucceeded
    ) {
      if (purchase.plan !== "subscription" || purchase.billing !== "monthly") {
        throw new Error("Verified Waffo subscription event has the wrong product.");
      }
      if (event.data.paymentStatus !== "succeeded") {
        throw new Error("Verified Waffo subscription payment is not successful.");
      }
      if (event.eventType === WebhookEventType.SubscriptionPaymentSucceeded) {
        const existingStatus = await store.getSubscriptionStatus(event.data.orderId, checkout.billingSubjectId);
        if (existingStatus === "canceled") {
          throw new Error("Canceled Waffo subscription cannot receive a future period grant.");
        }
      }
      const billingPeriod = period(event);
      await store.syncSubscription({
        providerSubscriptionId: event.data.orderId,
        subjectId: checkout.billingSubjectId,
        status: "active",
        periodStart: billingPeriod.start,
        periodEnd: billingPeriod.end,
      });
      result = await store.insertGrant({
        subjectId: checkout.billingSubjectId,
        plan: "subscription",
        rows: paidPlans.subscription.rows,
        grantKey: `subscription:${event.data.orderId}:${billingPeriod.start}`,
        orderId,
        periodStart: billingPeriod.start,
        periodEnd: billingPeriod.end,
      });
      await store.markCheckoutStatus(checkout.id, "completed");
    } else if (event.eventType === WebhookEventType.RefundSucceeded) {
      if (event.data.refundStatus !== "succeeded") throw new Error("Verified Waffo refund is not successful.");
      if (purchase.billing === "one_time") {
        await store.recordRefund(
          checkout.billingSubjectId,
          event.data.orderId,
          orderId,
          paidPlans[purchase.plan].rows,
        );
      }
      await store.markCheckoutStatus(checkout.id, "refunded");
      result = "refunded";
    } else if (event.eventType === WebhookEventType.RefundFailed) {
      if (event.data.refundStatus !== "failed") throw new Error("Verified Waffo refund failure is invalid.");
      result = "recorded";
    } else {
      if (purchase.plan !== "subscription") throw new Error("Subscription state event has the wrong product.");
      const hasPeriod = event.data.currentPeriodStart && event.data.currentPeriodEnd;
      const billingPeriod = hasPeriod ? period(event) : null;
      await store.syncSubscription({
        providerSubscriptionId: event.data.orderId,
        subjectId: checkout.billingSubjectId,
        status: subscriptionStatus(event.eventType, event.data.orderStatus),
        periodStart: billingPeriod?.start ?? null,
        periodEnd: billingPeriod?.end ?? null,
      });
      result = "synchronized";
    }

    if (emailIdentityHmac) {
      await store.observeBuyerIdentity({
        subjectId: checkout.billingSubjectId,
        emailIdentityHmac,
        providerOrderId: event.data.orderId,
      });
    }

    await store.markPaymentEvent(event.id, claim.claimToken, "processed");
    return { result, plan: purchase.plan };
  } catch (error) {
    await store.markPaymentEvent(event.id, claim.claimToken, "failed", "FULFILLMENT_FAILED");
    throw error;
  }
}
