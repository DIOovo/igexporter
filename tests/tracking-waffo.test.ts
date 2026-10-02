import { WebhookEventType } from "@waffo/pancake-ts";
import { describe, expect, it, vi } from "vitest";

import type { BillingStore } from "@/lib/billing/store";
import type { TrackingPaidPlan } from "@/lib/pricing";
import type { TrackingStore } from "@/lib/tracking/store";
import { fulfillVerifiedWaffoEvent } from "@/lib/waffo/fulfillment";
import { isWaffoProductConfigured, recognizeWaffoProduct } from "@/lib/waffo/config";
import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";

const environment = {
  WAFFO_STORE_ID: "STO_tracking",
  WAFFO_PRODUCT_ID_TRACKING_WEEKLY: "PROD_5l8qA3gdr5pLYY85RBQt2Q",
  WAFFO_PRODUCT_ID_TRACKING_PRO: "PROD_0RTVCgriKaRM3CkwWq0tOU",
  WAFFO_PRODUCT_ID_TRACKING_PLUS: "PROD_15qbauFtPeAcMm7MiyX0X3",
  WAFFO_PRODUCT_ID_TRACKING_YEARLY: "PROD_3ECYFOjf8hXJv9Gdmm22ae",
  BILLING_IDENTITY_HMAC_SECRET: "a".repeat(64),
};

function event(eventType: string, overrides: Record<string, unknown> = {}): VerifiedWaffoEvent {
  return {
    id: `event-${eventType}`,
    eventId: `event-${eventType}`,
    eventType,
    mode: "prod",
    storeId: "STO_tracking",
    timestamp: "2026-10-01T00:00:00.000Z",
    data: {
      amount: "29.00",
      currency: "USD",
      orderId: "ORD_tracking",
      orderStatus: "active",
      paymentStatus: "succeeded",
      orderMerchantExternalId: "checkout-ref",
      billingPeriod: "monthly",
      currentPeriodStart: "2026-10-01T00:00:00.000Z",
      currentPeriodEnd: "2026-11-01T00:00:00.000Z",
      orderMetadata: {
        plan: "tracking_pro",
        productId: environment.WAFFO_PRODUCT_ID_TRACKING_PRO,
        checkoutRef: "checkout-ref",
        environment: "prod",
        integration: "igfollowerexporter",
      },
      ...overrides,
    },
  } as unknown as VerifiedWaffoEvent;
}

function stores(options: { duplicate?: boolean; existing?: boolean; plan?: TrackingPaidPlan } = {}) {
  const plan = options.plan ?? "tracking_pro";
  const subscription = options.existing ? {
    providerSubscriptionId: "ORD_tracking",
    subjectId: "subject-1",
    productKey: plan,
    status: "active" as const,
    periodStart: "2026-10-01T00:00:00.000Z",
    periodEnd: "2026-11-01T00:00:00.000Z",
    orderId: "order-row",
  } : null;
  const billing = {
    getWaffoSubscription: vi.fn(async () => null),
    getCheckoutReference: vi.fn(async () => ({ id: "checkout-ref", billingSubjectId: "subject-1", productKey: plan, mode: "prod", status: "pending" })),
    beginPaymentEvent: vi.fn(async () => options.duplicate
      ? { claimed: false, duplicate: true, status: "processed", claimToken: null }
      : { claimed: true, duplicate: false, status: "processing", claimToken: "claim" }),
    recordOrder: vi.fn(async () => "order-row"),
    markCheckoutStatus: vi.fn(async () => undefined),
    observeBuyerIdentity: vi.fn(async () => "already_observed"),
    markPaymentEvent: vi.fn(async () => undefined),
  };
  const tracking = {
    getWaffoSubscription: vi.fn(async () => subscription),
    syncSubscription: vi.fn(async () => undefined),
    syncEntitlement: vi.fn(async () => "granted" as const),
  };
  return { billing: billing as unknown as BillingStore, tracking: tracking as unknown as TrackingStore, billingMock: billing, trackingMock: tracking };
}

describe("Tracking Waffo integration", () => {
  it("keeps checkout unavailable without a real Product ID and recognizes only configured products", () => {
    expect(isWaffoProductConfigured("tracking_pro", {})).toBe(false);
    expect([
      recognizeWaffoProduct(environment.WAFFO_PRODUCT_ID_TRACKING_WEEKLY, environment),
      recognizeWaffoProduct(environment.WAFFO_PRODUCT_ID_TRACKING_PRO, environment),
      recognizeWaffoProduct(environment.WAFFO_PRODUCT_ID_TRACKING_PLUS, environment),
      recognizeWaffoProduct(environment.WAFFO_PRODUCT_ID_TRACKING_YEARLY, environment),
    ]).toEqual([
      { plan: "tracking_weekly", productLine: "tracking", capacity: 4_000, billing: "weekly" },
      { plan: "tracking_pro", productLine: "tracking", capacity: 5_000, billing: "monthly" },
      { plan: "tracking_plus", productLine: "tracking", capacity: 10_000, billing: "monthly" },
      { plan: "tracking_yearly", productLine: "tracking", capacity: 5_000, billing: "yearly" },
    ]);
    expect(recognizeWaffoProduct("PROD_unknown", environment)).toBeNull();
  });

  it("fulfills activation idempotently without granting Export rows", async () => {
    const first = stores();
    await expect(fulfillVerifiedWaffoEvent(event(WebhookEventType.SubscriptionActivated), {
      environment, store: first.billing, trackingStore: first.tracking,
    })).resolves.toEqual({ result: "granted", plan: "tracking_pro" });
    expect(first.trackingMock.syncEntitlement).toHaveBeenCalledWith(expect.objectContaining({ plan: "tracking_pro", status: "active" }));
    expect(first.billingMock).not.toHaveProperty("insertGrant");

    const duplicate = stores({ duplicate: true });
    await expect(fulfillVerifiedWaffoEvent(event(WebhookEventType.SubscriptionActivated), {
      environment, store: duplicate.billing, trackingStore: duplicate.tracking,
    })).resolves.toEqual({ result: "duplicate", plan: "tracking_pro" });
    expect(duplicate.trackingMock.syncEntitlement).not.toHaveBeenCalled();
  });

  it.each([
    ["tracking_weekly", environment.WAFFO_PRODUCT_ID_TRACKING_WEEKLY, "4.99", "weekly", 4_000],
    ["tracking_pro", environment.WAFFO_PRODUCT_ID_TRACKING_PRO, "29.00", "monthly", 5_000],
    ["tracking_plus", environment.WAFFO_PRODUCT_ID_TRACKING_PLUS, "49.00", "monthly", 10_000],
    ["tracking_yearly", environment.WAFFO_PRODUCT_ID_TRACKING_YEARLY, "290.00", "yearly", 5_000],
  ] as const)("maps and fulfills %s exclusively as Tracking", async (plan, productId, amount, billingPeriod, capacity) => {
    const current = stores({ plan });
    const activation = event(WebhookEventType.SubscriptionActivated, {
      amount,
      billingPeriod,
      orderMetadata: {
        plan,
        productId,
        checkoutRef: "checkout-ref",
        environment: "prod",
        integration: "igfollowerexporter",
      },
    });

    await expect(fulfillVerifiedWaffoEvent(activation, {
      environment,
      store: current.billing,
      trackingStore: current.tracking,
    })).resolves.toEqual({ result: "granted", plan });
    expect(current.trackingMock.syncEntitlement).toHaveBeenCalledWith(expect.objectContaining({ plan }));
    expect(recognizeWaffoProduct(productId, environment)).toMatchObject({ plan, capacity, productLine: "tracking" });
    expect(current.billingMock).not.toHaveProperty("insertGrant");
  });

  it("updates renewal periods and cancellation state on the same Tracking entitlement", async () => {
    const renewal = stores({ existing: true });
    await fulfillVerifiedWaffoEvent(event(WebhookEventType.SubscriptionRenewed, {
      orderMetadata: undefined,
      currentPeriodStart: "2026-11-01T00:00:00.000Z",
      currentPeriodEnd: "2026-12-01T00:00:00.000Z",
    }), { environment, store: renewal.billing, trackingStore: renewal.tracking });
    expect(renewal.trackingMock.syncEntitlement).toHaveBeenCalledWith(expect.objectContaining({
      status: "active", periodStart: "2026-11-01T00:00:00.000Z", periodEnd: "2026-12-01T00:00:00.000Z",
    }));

    const canceling = stores({ existing: true });
    await fulfillVerifiedWaffoEvent(event(WebhookEventType.SubscriptionCanceling, {
      orderMetadata: undefined, orderStatus: "canceling", currentPeriodStart: undefined, currentPeriodEnd: undefined,
    }), { environment, store: canceling.billing, trackingStore: canceling.tracking });
    expect(canceling.trackingMock.syncEntitlement).toHaveBeenCalledWith(expect.objectContaining({ status: "canceling" }));

    for (const [eventType, orderStatus] of [
      [WebhookEventType.SubscriptionCanceled, "canceled"],
      [WebhookEventType.SubscriptionPastDue, "past_due"],
    ] as const) {
      const inactive = stores({ existing: true });
      await fulfillVerifiedWaffoEvent(event(eventType, {
        orderMetadata: undefined,
        orderStatus,
        currentPeriodStart: undefined,
        currentPeriodEnd: undefined,
      }), { environment, store: inactive.billing, trackingStore: inactive.tracking });
      expect(inactive.trackingMock.syncEntitlement).toHaveBeenCalledWith(expect.objectContaining({ status: orderStatus }));
      expect(inactive.trackingMock).not.toHaveProperty("deleteSnapshots");
    }
  });
});
