import * as pvuv from "@/lib/pvuv/server";
import { Environment, WebhookEventType } from "@waffo/pancake-ts";
import { describe, expect, it, vi } from "vitest";

import type { BillingStore } from "@/lib/billing/store";
import {
  BillingIdentityConfigurationError,
  createEmailIdentityHmac,
} from "@/lib/billing/customer-identity";
import type {
  BillingMode,
  BuyerIdentityObservation,
  CheckoutReference,
  PaymentEventClaim,
  RowReservation,
} from "@/lib/billing/types";
import type { PaidPlan } from "@/lib/pricing";
import { fulfillVerifiedWaffoEvent } from "@/lib/waffo/fulfillment";
import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";

const subjectId = "11111111-1111-4111-8111-111111111111";
const checkoutId = "22222222-2222-4222-8222-222222222222";
const changeReferenceId = "33333333-3333-4333-8333-333333333333";
const environment = {
  WAFFO_STORE_ID: "STO_production",
  WAFFO_PRODUCT_ID_19: "PROD_starter",
  WAFFO_PRODUCT_ID_39: "PROD_scale",
  WAFFO_PRODUCT_ID_SCALE_149: "PROD_scale_pack",
  WAFFO_PRODUCT_ID_SUBSCRIPTION_29: "PROD_subscription",
  WAFFO_PRODUCT_ID_PRO_49: "PROD_pro_49",
  WAFFO_PRODUCT_ID_BUNDLE_PRO: "PROD_bundle",
  BILLING_IDENTITY_HMAC_SECRET: "billing-identity-test-secret",
};

interface StoredGrant {
  subjectId: string;
  plan: PaidPlan;
  rows: number;
  grantKey: string;
  periodStart?: string;
  periodEnd?: string;
}

interface StoredUsage {
  subjectId: string;
  reservedRows: number;
  consumedRows: number | null;
  status: "reserved" | "committed" | "released";
}

class InMemoryBillingStore {
  readonly checkout: CheckoutReference;
  readonly syncBundleSubscription = vi.fn(async (): Promise<boolean> => true);
  readonly events = new Map<string, "processing" | "processed" | "failed">();
  readonly orders = new Map<string, { id: string; subjectId: string; plan: PaidPlan }>();
  readonly grants = new Map<string, StoredGrant>();
  readonly subscriptions = new Map<string, {
    productKey: "subscription" | "pro_49";
    status: "active" | "canceling" | "canceled" | "past_due";
    periodStart: string | null;
    periodEnd: string | null;
  }>();
  readonly usages = new Map<string, StoredUsage>();
  readonly checkoutStatuses: string[] = [];
  readonly refunds = new Set<string>();
  readonly refundAdjustments: Array<{ providerOrderId: string; rows: number }> = [];
  planChangeStatus: "pending" | "completed" | "failed" = "pending";
  readonly closedPeriods: string[] = [];
  readonly customers = new Map<string, { canonicalSubjectId: string }>();
  readonly identityMappings = new Map<string, "waffo_observed" | "verified">();
  readonly identityClaims = new Set<string>();
  readonly normalizedPayloads: Array<Record<string, unknown>> = [];
  grantInsertAttempts = 0;
  orderWrites = 0;

  constructor(plan: PaidPlan) {
    this.checkout = {
      id: checkoutId,
      billingSubjectId: subjectId,
      productKey: plan,
      mode: "prod",
      status: "pending",
    };
  }

  asProductionStore(): BillingStore {
    return this as unknown as BillingStore;
  }

  async getCheckoutReference(referenceId: string): Promise<CheckoutReference | null> {
    return referenceId === this.checkout.id ? this.checkout : null;
  }

  async beginPaymentEvent(input: {
    eventId: string;
    eventType: string;
    mode: BillingMode;
    providerOrderId: string;
    normalizedPayload: Record<string, unknown>;
  }): Promise<PaymentEventClaim> {
    if (this.events.has(input.eventId)) {
      return { claimed: false, duplicate: true, status: this.events.get(input.eventId)!, claimToken: null };
    }
    this.normalizedPayloads.push(input.normalizedPayload);
    this.events.set(input.eventId, "processing");
    return { claimed: true, duplicate: false, status: "processing", claimToken: `claim:${input.eventId}` };
  }

  async observeBuyerIdentity(input: {
    subjectId: string;
    emailIdentityHmac: string;
    providerOrderId: string;
  }): Promise<BuyerIdentityObservation> {
    const customer = this.customers.get(input.emailIdentityHmac);
    if (!customer) {
      this.customers.set(input.emailIdentityHmac, {
        canonicalSubjectId: input.subjectId,
      });
      this.identityMappings.set(input.subjectId, "waffo_observed");
      return "created_customer";
    }
    if (customer.canonicalSubjectId === input.subjectId) return "canonical_match";

    const claimKey = `${input.emailIdentityHmac}:${input.subjectId}:${input.providerOrderId}`;
    if (this.identityClaims.has(claimKey)) return "already_observed";
    this.identityClaims.add(claimKey);
    return "pending_verification";
  }

  async markPaymentEvent(
    eventId: string,
    _claimToken: string,
    status: "processed" | "failed",
  ): Promise<void> {
    this.events.set(eventId, status);
  }

  async recordOrder(input: {
    providerOrderId: string;
    checkout: CheckoutReference;
    plan: PaidPlan;
  }): Promise<string> {
    this.orderWrites += 1;
    const existing = this.orders.get(input.providerOrderId);
    if (existing) {
      if (existing.subjectId !== input.checkout.billingSubjectId || existing.plan !== input.plan) {
        throw new Error("Payment order identity conflict.");
      }
      return existing.id;
    }
    const order = {
      id: `internal:${input.providerOrderId}`,
      subjectId: input.checkout.billingSubjectId,
      plan: input.plan,
    };
    this.orders.set(input.providerOrderId, order);
    return order.id;
  }

  async insertGrant(input: StoredGrant & { orderId?: string }): Promise<"granted" | "existing"> {
    this.grantInsertAttempts += 1;
    if (this.grants.has(input.grantKey)) return "existing";
    this.grants.set(input.grantKey, {
      subjectId: input.subjectId,
      plan: input.plan,
      rows: input.rows,
      grantKey: input.grantKey,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
    });
    return "granted";
  }

  async syncSubscription(input: {
    providerSubscriptionId: string;
    productKey: "subscription" | "pro_49";
    status: "active" | "canceling" | "canceled" | "past_due";
    periodStart: string | null;
    periodEnd: string | null;
  }): Promise<void> {
    this.subscriptions.set(input.providerSubscriptionId, {
      productKey: input.productKey,
      status: input.status,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
    });
  }

  async getWaffoSubscription(providerSubscriptionId: string) {
    const subscription = this.subscriptions.get(providerSubscriptionId);
    const order = this.orders.get(providerSubscriptionId);
    if (!subscription || !order) return null;
    return {
      providerSubscriptionId,
      subjectId: order.subjectId,
      orderId: order.id,
      productKey: subscription.productKey,
      status: subscription.status,
      periodStart: subscription.periodStart,
      periodEnd: subscription.periodEnd,
    };
  }

  async getProPlanChangeReference(referenceId: string, providerSubscriptionId: string) {
    if (referenceId !== changeReferenceId || providerSubscriptionId !== "subscription-order") return null;
    return {
      checkoutReferenceId: changeReferenceId,
      providerSubscriptionId,
      subjectId,
      status: this.planChangeStatus,
      originPeriodStart: "2026-09-01T00:00:00.000Z",
      originPeriodEnd: "2026-10-01T00:00:00.000Z",
    };
  }

  async markProPlanChange(_referenceId: string, status: "completed" | "failed") {
    this.planChangeStatus = status;
  }

  async closeLegacySubscriptionPeriod(_subjectId: string, _providerSubscriptionId: string, periodStart: string) {
    this.closedPeriods.push(periodStart);
  }

  async getSubscriptionStatus(providerSubscriptionId: string): Promise<string | null> {
    return this.subscriptions.get(providerSubscriptionId)?.status ?? null;
  }

  async markCheckoutStatus(_referenceId: string, status: "completed" | "refunded"): Promise<void> {
    this.checkoutStatuses.push(status);
  }

  async recordRefund(
    ...args: Parameters<BillingStore["recordRefund"]>
  ): Promise<"adjusted" | "existing"> {
    const providerOrderId = args[1];
    if (this.refunds.has(providerOrderId)) return "existing";
    this.refunds.add(providerOrderId);
    this.refundAdjustments.push({ providerOrderId, rows: args[3] });
    return "adjusted";
  }

  private usedRows(): number {
    return [...this.usages.values()].reduce((total, usage) => {
      if (usage.status === "reserved") return total + usage.reservedRows;
      if (usage.status === "committed") return total + (usage.consumedRows ?? 0);
      return total;
    }, 0);
  }

  remainingRows(): number {
    const granted = [...this.grants.values()].reduce((total, grant) => total + grant.rows, 0);
    return Math.max(0, granted - this.usedRows());
  }

  async reserveRows(requestedSubjectId: string, requestedRows: number): Promise<RowReservation> {
    const usageId = `usage:${this.usages.size + 1}`;
    const reservedRows = Math.min(requestedRows, this.remainingRows());
    if (reservedRows > 0) {
      this.usages.set(usageId, {
        subjectId: requestedSubjectId,
        reservedRows,
        consumedRows: null,
        status: "reserved",
      });
    }
    return { usageId, reservedRows, remainingRows: this.remainingRows() };
  }

  async settleRows(usageId: string, actualRows: number): Promise<void> {
    const usage = this.usages.get(usageId);
    if (!usage || usage.status !== "reserved" || actualRows > usage.reservedRows) {
      throw new Error("Invalid settlement.");
    }
    usage.status = "committed";
    usage.consumedRows = actualRows;
  }

  async releaseRows(usageId: string): Promise<void> {
    const usage = this.usages.get(usageId);
    if (usage?.status === "reserved") usage.status = "released";
  }
}

function event(input: {
  eventId?: string;
  eventType?: string;
  orderId?: string;
  plan?: PaidPlan;
  orderStatus?: string;
  paymentStatus?: string;
  periodStart?: string;
  periodEnd?: string;
  refundStatus?: string;
  buyerEmail?: string;
  paymentDate?: string;
  oneTimeExpiryPolicy?: string;
  checkoutRef?: string;
  planChange?: boolean;
  amount?: string;
} = {}): VerifiedWaffoEvent {
  const plan = input.plan ?? "starter";
  const productId = plan === "starter"
    ? environment.WAFFO_PRODUCT_ID_19
    : plan === "scale"
      ? environment.WAFFO_PRODUCT_ID_39
      : plan === "scale_pack"
        ? environment.WAFFO_PRODUCT_ID_SCALE_149
      : plan === "pro_49"
        ? environment.WAFFO_PRODUCT_ID_PRO_49
      : plan === "pro_bundle" ? environment.WAFFO_PRODUCT_ID_BUNDLE_PRO : environment.WAFFO_PRODUCT_ID_SUBSCRIPTION_29;

  return {
    id: input.eventId ?? "delivery-1",
    timestamp: "2026-09-08T12:00:00.000Z",
    eventType: input.eventType ?? WebhookEventType.OrderCompleted,
    eventId: `business:${input.eventId ?? "delivery-1"}`,
    storeId: "STO_production",
    storeName: "Production store",
    mode: Environment.Prod,
    data: {
      orderId: input.orderId ?? "order-1",
      orderStatus: input.orderStatus ?? (plan === "subscription" || plan === "pro_49" || plan === "pro_bundle" ? "active" : "completed"),
      orderMerchantExternalId: input.checkoutRef ?? checkoutId,
      buyerEmail: input.buyerEmail ?? "buyer@example.test",
      currency: "USD",
      amount: input.amount ?? (plan === "starter" ? "19.00" : plan === "scale" ? "39.00" : plan === "scale_pack" ? "149.00" : (plan === "pro_49" || plan === "pro_bundle") ? "49.00" : "29.00"),
      taxAmount: "0.00",
      productName: plan,
      paymentStatus: input.paymentStatus,
      paymentDate: input.paymentDate,
      billingPeriod: plan === "subscription" || plan === "pro_49" || plan === "pro_bundle" ? "monthly" : undefined,
      currentPeriodStart: input.periodStart,
      currentPeriodEnd: input.periodEnd,
      refundStatus: input.refundStatus,
      orderMetadata: {
        checkoutRef: input.checkoutRef ?? checkoutId,
        environment: "prod",
        integration: "igfollowerexporter",
        plan,
        productId,
        ...(input.planChange ? { sourcePlan: "subscription", targetPlan: "pro_49" } : {}),
        ...(input.oneTimeExpiryPolicy ? { oneTimeExpiryPolicy: input.oneTimeExpiryPolicy } : {}),
      },
    },
  };
}

async function fulfill(
  store: InMemoryBillingStore,
  verifiedEvent: VerifiedWaffoEvent,
) {
  return fulfillVerifiedWaffoEvent(verifiedEvent, {
    environment,
    store: store.asProductionStore(),
  });
}

describe("durable Waffo fulfillment", () => {
  it("activates both membership benefits with one idempotent paid event and rejects the wrong price", async () => {
    const store = new InMemoryBillingStore("pro_bundle");
    const purchase = {
      plan: "pro_bundle" as const,
      eventType: WebhookEventType.SubscriptionActivated,
      paymentStatus: "succeeded",
      periodStart: "2026-09-01T00:00:00.000Z",
      periodEnd: "2026-10-01T00:00:00.000Z",
    };
    await expect(fulfill(store, event({ ...purchase, amount: "1.00" }))).rejects.toThrow(/does not match the catalog/);
    expect(store.syncBundleSubscription).not.toHaveBeenCalled();
    expect(await fulfill(store, event(purchase))).toMatchObject({ plan: "pro_bundle", result: "granted" });
    expect(await fulfill(store, event(purchase))).toMatchObject({ result: "duplicate" });
    expect(store.syncBundleSubscription).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      status: "active",
      subjectId,
      grantExport: true,
      periodStart: purchase.periodStart,
      periodEnd: purchase.periodEnd,
    }));
    expect(store.grantInsertAttempts).toBe(0);
    expect(store.checkoutStatuses).toEqual(["completed"]);
  });

  it.each([
    { total: "49.00", subtotal: "45.00" },
    { total: "53.00", subtotal: "49.00" },
  ])("uses the verified subscription planPrice (total $total, subtotal $subtotal)", async (planPrice) => {
    const store = new InMemoryBillingStore("pro_bundle");
    const order = vi.spyOn(store, "recordOrder");
    const verified = event({
      plan: "pro_bundle",
      amount: "1.00",
      eventType: WebhookEventType.SubscriptionActivated,
      periodStart: "2026-09-01",
      periodEnd: "2026-10-01",
    });
    verified.data.planPrice = planPrice;

    expect(await fulfill(store, verified)).toMatchObject({ plan: "pro_bundle", result: "granted" });
    expect(order).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: planPrice.total }));
  });

  it("does not use a legacy amount to override the planPrice of a different membership", async () => {
    const store = new InMemoryBillingStore("pro_bundle");
    const verified = event({ plan: "pro_bundle", eventType: WebhookEventType.SubscriptionActivated });
    verified.data.planPrice = { total: "39.00", subtotal: "39.00" };
    await expect(fulfill(store, verified)).rejects.toThrow(/does not match the catalog/);
    expect(store.syncBundleSubscription).not.toHaveBeenCalled();
  });

  it("uses the verified payment date for a marked new one-time purchase", async () => {
    const store = new InMemoryBillingStore("starter");
    await fulfill(store, event({
      eventId: "new-policy-order",
      paymentStatus: "succeeded",
      paymentDate: "2026-09-22",
      oneTimeExpiryPolicy: "12m-v1",
    }));
    expect(store.grants.get("order:order-1")).toMatchObject({
      periodStart: "2026-09-22T00:00:00.000Z",
      periodEnd: "2027-09-22T00:00:00.000Z",
    });
  });

  it("uses the signed completed-event timestamp when Waffo omits paymentDate", async () => {
    const store = new InMemoryBillingStore("starter");
    await fulfill(store, event({
      eventId: "new-policy-no-payment-date",
      paymentStatus: "succeeded",
      oneTimeExpiryPolicy: "12m-v1",
    }));
    expect(store.grants.get("order:order-1")).toMatchObject({
      periodStart: "2026-09-08T12:00:00.000Z",
      periodEnd: "2027-09-08T12:00:00.000Z",
    });
  });

  it("leaves a replayed old one-time purchase permanently dated", async () => {
    const store = new InMemoryBillingStore("starter");
    await fulfill(store, event({ eventId: "legacy-order", paymentStatus: "succeeded", paymentDate: "2026-09-01" }));
    expect(store.grants.get("order:order-1")?.periodEnd).toBeUndefined();
  });

  it("creates one waffo-observed customer without persisting or logging raw email", async () => {
    const store = new InMemoryBillingStore("starter");
    const rawEmail = "  Buyer+Starter@Example.TEST  ";
    const log = vi.spyOn(console, "log");
    const info = vi.spyOn(console, "info");
    const error = vi.spyOn(console, "error");

    await expect(fulfill(store, event({
      paymentStatus: "succeeded",
      buyerEmail: rawEmail,
    }))).resolves.toEqual({ result: "granted", plan: "starter" });

    const expectedHmac = createEmailIdentityHmac(
      rawEmail,
      environment.BILLING_IDENTITY_HMAC_SECRET,
    );
    expect(store.customers).toEqual(new Map([
      [expectedHmac, { canonicalSubjectId: subjectId }],
    ]));
    expect(store.identityMappings).toEqual(new Map([
      [subjectId, "waffo_observed"],
    ]));
    expect(store.identityClaims).toHaveLength(0);
    expect(JSON.stringify(store.normalizedPayloads)).not.toContain(rawEmail.trim());
    expect(JSON.stringify(store.normalizedPayloads)).not.toContain("buyerEmail");
    expect(JSON.stringify([log.mock.calls, info.mock.calls, error.mock.calls]))
      .not.toContain(rawEmail.trim());
    expect(JSON.stringify([log.mock.calls, info.mock.calls, error.mock.calls]))
      .not.toContain(expectedHmac);

    vi.restoreAllMocks();
  });

  it("fails closed before payment writes when a buyer email has no HMAC secret", async () => {
    const store = new InMemoryBillingStore("starter");

    await expect(fulfillVerifiedWaffoEvent(event({ paymentStatus: "succeeded" }), {
      environment: { ...environment, BILLING_IDENTITY_HMAC_SECRET: "" },
      store: store.asProductionStore(),
    })).rejects.toThrow(BillingIdentityConfigurationError);

    expect(store.events).toHaveLength(0);
    expect(store.orders).toHaveLength(0);
    expect(store.grants).toHaveLength(0);
    expect(store.customers).toHaveLength(0);
  });

  it("treats an empty verified buyer email as unavailable without blocking payment", async () => {
    const store = new InMemoryBillingStore("starter");

    await expect(fulfill(store, event({
      paymentStatus: "succeeded",
      buyerEmail: "   ",
    }))).resolves.toEqual({ result: "granted", plan: "starter" });

    expect(store.grants).toHaveLength(1);
    expect(store.customers).toHaveLength(0);
    expect(store.identityMappings).toHaveLength(0);
  });

  it("grants Starter once across both delivery and business-order replays", async () => {
    const store = new InMemoryBillingStore("starter");
    const first = event({ paymentStatus: "succeeded" });

    await expect(fulfill(store, first)).resolves.toEqual({ result: "granted", plan: "starter" });
    expect(store.remainingRows()).toBe(3_000);

    const usage = await store.reserveRows(subjectId, 400);
    await store.settleRows(usage.usageId, 275);
    expect(store.remainingRows()).toBe(2_725);

    await expect(fulfill(store, first)).resolves.toEqual({ result: "duplicate", plan: "starter" });
    await expect(fulfill(store, event({
      eventId: "delivery-2",
      paymentStatus: "succeeded",
    }))).resolves.toEqual({
      result: "existing",
      plan: "starter",
    });
    expect(store.grants).toHaveLength(1);
    expect(store.grantInsertAttempts).toBe(2);
    expect(store.remainingRows()).toBe(2_725);
    expect(store.customers).toHaveLength(1);
    expect(store.identityMappings).toHaveLength(1);
    expect(store.identityClaims).toHaveLength(0);
  });

  it("keeps a different subject separate and creates only a pending claim", async () => {
    const store = new InMemoryBillingStore("starter");
    const subjectB = "33333333-3333-4333-8333-333333333333";

    await fulfill(store, event({
      eventId: "delivery-a",
      orderId: "order-a",
      paymentStatus: "succeeded",
    }));
    store.checkout.billingSubjectId = subjectB;
    await expect(fulfill(store, event({
      eventId: "delivery-b",
      orderId: "order-b",
      paymentStatus: "succeeded",
    }))).resolves.toEqual({ result: "granted", plan: "starter" });

    expect(store.customers).toHaveLength(1);
    expect(store.identityMappings.get(subjectId)).toBe("waffo_observed");
    expect(store.identityMappings.has(subjectB)).toBe(false);
    expect(store.identityClaims).toHaveLength(1);
    expect([...store.grants.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ subjectId, grantKey: "order:order-a" }),
      expect.objectContaining({ subjectId: subjectB, grantKey: "order:order-b" }),
    ]));

    await expect(fulfill(store, event({
      eventId: "delivery-b",
      orderId: "order-b",
      paymentStatus: "succeeded",
    }))).resolves.toEqual({ result: "duplicate", plan: "starter" });
    expect(store.customers).toHaveLength(1);
    expect(store.identityClaims).toHaveLength(1);
    expect(store.grants).toHaveLength(2);
  });

  it("grants the Advanced pack's catalog-controlled 8,000 rows", async () => {
    const store = new InMemoryBillingStore("scale");

    await expect(fulfill(store, event({ plan: "scale", paymentStatus: "succeeded" })))
      .resolves.toEqual({ result: "granted", plan: "scale" });

    expect([...store.grants.values()]).toEqual([
      expect.objectContaining({ plan: "scale", rows: 8_000, grantKey: "order:order-1" }),
    ]);
  });

  it("grants Scale 50,000 rows once with a 12-calendar-month expiry and buyer identity", async () => {
    const store = new InMemoryBillingStore("scale_pack");
    const scaleEvent = event({
      plan: "scale_pack",
      paymentStatus: "succeeded",
      paymentDate: "2026-09-22",
      oneTimeExpiryPolicy: "12m-v1",
    });
    await expect(fulfill(store, scaleEvent)).resolves.toEqual({ result: "granted", plan: "scale_pack" });
    await expect(fulfill(store, scaleEvent)).resolves.toEqual({ result: "duplicate", plan: "scale_pack" });
    expect([...store.grants.values()]).toEqual([
      expect.objectContaining({
        plan: "scale_pack",
        rows: 50_000,
        grantKey: "order:order-1",
        periodStart: "2026-09-22T00:00:00.000Z",
        periodEnd: "2027-09-22T00:00:00.000Z",
      }),
    ]);
    expect(store.customers).toHaveLength(1);
    expect(store.identityMappings.get(subjectId)).toBe("waffo_observed");
  });

  it("adjusts only the Scale order for a Scale refund", async () => {
    const store = new InMemoryBillingStore("scale_pack");
    await fulfill(store, event({ plan: "scale_pack", paymentStatus: "succeeded", oneTimeExpiryPolicy: "12m-v1" }));
    await expect(fulfill(store, event({
      plan: "scale_pack",
      eventId: "scale-refund",
      eventType: WebhookEventType.RefundSucceeded,
      refundStatus: "succeeded",
    }))).resolves.toEqual({ result: "refunded", plan: "scale_pack" });
    expect(store.refundAdjustments).toEqual([{ providerOrderId: "order-1", rows: 50_000 }]);
  });

  it("grants Pro once per billing period and never grants for state-only events", async () => {
    const store = new InMemoryBillingStore("subscription");
    const september = {
      plan: "subscription" as const,
      orderId: "subscription-order",
      periodStart: "2026-09-01T00:00:00.000Z",
      periodEnd: "2026-10-01T00:00:00.000Z",
    };

    await expect(fulfill(store, event({
      ...september,
      eventId: "activation",
      eventType: WebhookEventType.SubscriptionActivated,
      paymentStatus: "succeeded",
    }))).resolves.toEqual({ result: "granted", plan: "subscription" });

    await expect(fulfill(store, event({
      ...september,
      eventId: "same-period-payment",
      eventType: WebhookEventType.SubscriptionPaymentSucceeded,
      paymentStatus: "succeeded",
    }))).resolves.toEqual({ result: "recorded", plan: "subscription" });
    expect(store.grants).toHaveLength(1);

    await expect(fulfill(store, event({
      plan: "subscription",
      orderId: "subscription-order",
      eventId: "october-payment",
      eventType: WebhookEventType.SubscriptionRenewed,
      paymentStatus: "succeeded",
      periodStart: "2026-10-01T00:00:00.000Z",
      periodEnd: "2026-11-01T00:00:00.000Z",
    }))).resolves.toEqual({ result: "granted", plan: "subscription" });
    expect(store.grants).toHaveLength(2);
    expect(store.customers).toHaveLength(1);
    expect(store.identityClaims).toHaveLength(0);
    expect([...store.grants.values()].map((grant) => grant.rows)).toEqual([8_000, 8_000]);

    await expect(fulfill(store, event({
      ...september,
      eventId: "canceling",
      eventType: WebhookEventType.SubscriptionCanceling,
      orderStatus: "canceling",
    }))).resolves.toEqual({ result: "synchronized", plan: "subscription" });
    expect(store.subscriptions.get("subscription-order")?.status).toBe("canceling");

    await expect(fulfill(store, event({
      ...september,
      eventId: "uncanceled",
      eventType: WebhookEventType.SubscriptionUncanceled,
      orderStatus: "active",
    }))).resolves.toEqual({ result: "synchronized", plan: "subscription" });
    expect(store.subscriptions.get("subscription-order")?.status).toBe("active");

    await expect(fulfill(store, event({
      ...september,
      eventId: "past-due",
      eventType: WebhookEventType.SubscriptionPastDue,
      orderStatus: "past_due",
    }))).resolves.toEqual({ result: "synchronized", plan: "subscription" });
    expect(store.subscriptions.get("subscription-order")?.status).toBe("past_due");
    expect(store.grants).toHaveLength(2);

    await expect(fulfill(store, event({
      ...september,
      eventId: "canceled",
      eventType: WebhookEventType.SubscriptionCanceled,
      orderStatus: "canceled",
    }))).resolves.toEqual({ result: "synchronized", plan: "subscription" });
    expect(store.subscriptions.get("subscription-order")?.status).toBe("canceled");
    expect(store.grants).toHaveLength(2);

    await expect(fulfill(store, event({
      plan: "subscription",
      orderId: "subscription-order",
      eventId: "post-cancel-payment",
      eventType: WebhookEventType.SubscriptionRenewed,
      paymentStatus: "succeeded",
      periodStart: "2026-11-01T00:00:00.000Z",
      periodEnd: "2026-12-01T00:00:00.000Z",
    }))).rejects.toThrow("renewal has no active subscription");
    expect(store.grants).toHaveLength(2);
  });

  it("grants a new Pro subscription 25,000 per period from subscription events", async () => {
    const store = new InMemoryBillingStore("pro_49");
    await expect(fulfill(store, event({
      plan: "pro_49", orderId: "new-pro-order", eventId: "pro-activation",
      eventType: WebhookEventType.SubscriptionActivated,
      periodStart: "2026-09-01T00:00:00Z", periodEnd: "2026-10-01T00:00:00Z",
    }))).resolves.toEqual({ result: "granted", plan: "pro_49" });
    expect([...store.grants.values()].map((grant) => grant.rows)).toEqual([25_000]);
    await expect(fulfill(store, event({
      plan: "pro_49", orderId: "new-pro-order", eventId: "pro-renewal",
      eventType: WebhookEventType.SubscriptionRenewed,
      periodStart: "2026-10-01T00:00:00Z", periodEnd: "2026-11-01T00:00:00Z",
    }))).resolves.toEqual({ result: "granted", plan: "pro_49" });
    expect([...store.grants.values()].map((grant) => grant.rows)).toEqual([25_000, 25_000]);
  });

  it("does not upgrade on scheduled or failed plan change, but grants only the 17K delta on confirmed change", async () => {
    const store = new InMemoryBillingStore("subscription");
    await fulfill(store, event({
      plan: "subscription", orderId: "subscription-order", eventId: "legacy-activation",
      eventType: WebhookEventType.SubscriptionActivated,
      periodStart: "2026-09-01T00:00:00Z", periodEnd: "2026-10-01T00:00:00Z",
    }));
    const change = {
      plan: "pro_49" as const, orderId: "subscription-order",
      checkoutRef: changeReferenceId, planChange: true,
      periodStart: "2026-09-01T00:00:00Z", periodEnd: "2026-10-01T00:00:00Z",
    };
    await expect(fulfill(store, event({ ...change, eventId: "scheduled", eventType: WebhookEventType.SubscriptionPlanChangeScheduled })))
      .resolves.toEqual({ result: "recorded", plan: "pro_49" });
    expect(store.grants).toHaveLength(1);
    expect(store.subscriptions.get("subscription-order")?.productKey).toBe("subscription");
    await expect(fulfill(store, event({ ...change, eventId: "failed", eventType: WebhookEventType.SubscriptionPlanChangeFailed })))
      .resolves.toEqual({ result: "recorded", plan: "pro_49" });
    expect(store.grants).toHaveLength(1);
    expect(store.planChangeStatus).toBe("failed");
    expect(store.checkoutStatuses.at(-1)).toBe("failed");
    store.planChangeStatus = "pending"; // Fixture represents a newly requested upgrade.
    await expect(fulfill(store, event({ ...change, eventId: "changed", eventType: WebhookEventType.SubscriptionPlanChanged })))
      .resolves.toEqual({ result: "granted", plan: "pro_49" });
    expect([...store.grants.values()].map((grant) => grant.rows)).toEqual([8_000, 17_000]);
    expect(store.subscriptions.get("subscription-order")?.productKey).toBe("pro_49");
    await expect(fulfill(store, event({ ...change, eventId: "changed-retry", eventType: WebhookEventType.SubscriptionPlanChanged })))
      .resolves.toEqual({ result: "existing", plan: "pro_49" });
    expect(store.grants).toHaveLength(2);
    await expect(fulfill(store, event({
      plan: "pro_49", orderId: "subscription-order", eventId: "same-period-renewal-after-change",
      eventType: WebhookEventType.SubscriptionRenewed,
      periodStart: "2026-09-01T00:00:00Z", periodEnd: "2026-10-01T00:00:00Z",
    }))).resolves.toEqual({ result: "existing", plan: "pro_49" });
    expect([...store.grants.values()].map((grant) => grant.rows)).toEqual([8_000, 17_000]);
    await expect(fulfill(store, event({
      plan: "subscription", orderId: "subscription-order", eventId: "late-legacy-activation",
      eventType: WebhookEventType.SubscriptionActivated,
      periodStart: "2026-09-01T00:00:00Z", periodEnd: "2026-10-01T00:00:00Z",
    }))).rejects.toThrow("cannot replace an upgraded subscription");
    expect(store.subscriptions.get("subscription-order")?.productKey).toBe("pro_49");
    await expect(fulfill(store, event({
      plan: "pro_49", orderId: "subscription-order", eventId: "after-upgrade-renewal",
      eventType: WebhookEventType.SubscriptionRenewed,
      periodStart: "2026-10-01T00:00:00Z", periodEnd: "2026-11-01T00:00:00Z",
    }))).resolves.toEqual({ result: "granted", plan: "pro_49" });
    expect([...store.grants.values()].map((grant) => grant.rows)).toEqual([8_000, 17_000, 25_000]);
  });

  it("marks a failed fulfillment retryable without issuing a grant", async () => {
    const store = new InMemoryBillingStore("starter");

    await expect(fulfill(store, event({ paymentStatus: "failed" })))
      .rejects.toThrow("not a completed one-time payment");

    expect(store.events.get("delivery-1")).toBe("failed");
    expect(store.grants).toHaveLength(0);
  });

  it("rejects a signed event from another Store before any durable write", async () => {
    const store = new InMemoryBillingStore("starter");
    const wrongStoreEvent = { ...event({ paymentStatus: "succeeded" }), storeId: "STO_other" };

    await expect(fulfill(store, wrongStoreEvent)).rejects.toThrow("different store");
    expect(store.events).toHaveLength(0);
    expect(store.orders).toHaveLength(0);
    expect(store.grants).toHaveLength(0);
  });

  it("records one-time refunds as an idempotent adjustment without deleting history", async () => {
    const store = new InMemoryBillingStore("starter");
    await fulfill(store, event({ paymentStatus: "succeeded" }));

    await expect(fulfill(store, event({
      eventId: "refund-1",
      eventType: WebhookEventType.RefundSucceeded,
      refundStatus: "succeeded",
    }))).resolves.toEqual({ result: "refunded", plan: "starter" });
    await expect(fulfill(store, event({
      eventId: "refund-2",
      eventType: WebhookEventType.RefundSucceeded,
      refundStatus: "succeeded",
    }))).resolves.toEqual({ result: "refunded", plan: "starter" });

    expect(store.refunds).toEqual(new Set(["order-1"]));
    expect(store.orders).toHaveLength(1);
    expect(store.grants).toHaveLength(1);
    expect(store.checkoutStatuses.at(-1)).toBe("refunded");
    expect(store.customers).toHaveLength(1);
    expect(store.identityMappings).toHaveLength(1);
  });
});

describe("row allowance reservation model", () => {
  function storeWithRows(rows: number): InMemoryBillingStore {
    const store = new InMemoryBillingStore("scale");
    store.grants.set("fixture", {
      subjectId,
      plan: "scale",
      rows,
      grantKey: "fixture",
    });
    return store;
  }

  it("settles partial exports using actual returned rows only", async () => {
    const store = storeWithRows(8_000);
    const reservation = await store.reserveRows(subjectId, 500);

    expect(reservation.reservedRows).toBe(500);
    expect(store.remainingRows()).toBe(7_500);

    await store.settleRows(reservation.usageId, 123);
    expect(store.remainingRows()).toBe(7_877);
  });

  it("releases the full reservation when an upstream export fails", async () => {
    const store = storeWithRows(3_000);
    const reservation = await store.reserveRows(subjectId, 1_000);
    expect(store.remainingRows()).toBe(2_000);

    await store.releaseRows(reservation.usageId);
    expect(store.remainingRows()).toBe(3_000);
  });

  it("does not overspend when two exports reserve concurrently", async () => {
    const store = storeWithRows(8_000);
    const reservations = await Promise.all([
      store.reserveRows(subjectId, 6_000),
      store.reserveRows(subjectId, 6_000),
    ]);

    expect(reservations.map((reservation) => reservation.reservedRows)).toEqual([6_000, 2_000]);
    expect(reservations.reduce((sum, reservation) => sum + reservation.reservedRows, 0)).toBe(8_000);
    expect(store.remainingRows()).toBe(0);
  });
});


it("reports revenue only after processed fulfillment, skips debug/default callers, and retries committed duplicates", async () => {
  const store = new InMemoryBillingStore("starter");
  const verified = event({ eventId: "analytics-order", paymentStatus: "succeeded" });
  const report = vi.spyOn(pvuv, "reportPayment").mockImplementation(async () => {
    expect(store.events.get(verified.id)).toBe("processed");
    expect(store.grants.size).toBe(1);
  });
  try {
    await fulfill(store, verified); expect(report).not.toHaveBeenCalled();
    await fulfillVerifiedWaffoEvent(verified, { environment, store: store.asProductionStore(), reportAnalytics: true });
    expect(report).toHaveBeenCalledOnce();
    const bad = event({ eventId: "invalid-analytics-order", paymentStatus: "failed" });
    await expect(fulfillVerifiedWaffoEvent(bad, { environment, store: store.asProductionStore(), reportAnalytics: true })).rejects.toThrow();
    expect(report).toHaveBeenCalledOnce();
  } finally { report.mockRestore(); }
});

it("does not issue annual credits when a change is scheduled and grants them on confirmed activation", async () => {
  const store = new InMemoryBillingStore("pro_bundle_annual");
  store.checkout.annualSwitchFrom = "ORD_monthly";
  const productionStore = store.asProductionStore();
  productionStore.postponeAnnualCheckout = vi.fn();
  const annualEnvironment = { ...environment, WAFFO_PRODUCT_ID_BUNDLE_ANNUAL: "PROD_annual" };
  const base = event({ plan: "pro_bundle_annual", orderId: "ORD_annual", amount: "500.00" });
  const metadata = { ...base.data.orderMetadata, plan: "pro_bundle_annual", productId: "PROD_annual", sourcePlan: "pro_bundle" };
  const scheduled: VerifiedWaffoEvent = { ...base, eventType: WebhookEventType.SubscriptionPlanChangeScheduled, data: {
    ...base.data, orderStatus: "pending", orderMetadata: metadata, billingPeriod: "yearly",
    planChange: { effectiveDate: "2026-10-01T00:00:00.000Z", chargedAmount: null },
  }};
  await expect(fulfillVerifiedWaffoEvent(scheduled, { store: productionStore, environment: annualEnvironment }))
    .resolves.toMatchObject({ result: "recorded" });
  expect(productionStore.postponeAnnualCheckout).toHaveBeenCalledWith(checkoutId, "2026-10-01T00:00:00.000Z");
  expect(store.syncBundleSubscription).not.toHaveBeenCalled();

  const confirmed: VerifiedWaffoEvent = { ...base, id: "delivery-confirmed", eventType: WebhookEventType.SubscriptionPlanChanged, data: {
    ...scheduled.data, orderStatus: "active", currentPeriodStart: "2026-10-01", currentPeriodEnd: "2027-10-01",
    planChange: { chargedAmount: "500.00" },
  }};
  const options = { store: productionStore, environment: annualEnvironment };
  await expect(fulfillVerifiedWaffoEvent(confirmed, options)).resolves.toMatchObject({ result: "granted" });
  await expect(fulfillVerifiedWaffoEvent(confirmed, options)).resolves.toMatchObject({ result: "duplicate" });
  expect(store.syncBundleSubscription).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    providerSubscriptionId: "ORD_annual", annual: true, switchFromMonthly: true, grantExport: true,
  }));
});

it("validates the annual price and annual billing interval on a new purchase", async () => {
  const store = new InMemoryBillingStore("pro_bundle_annual");
  const options = { store: store.asProductionStore(), environment: { ...environment, WAFFO_PRODUCT_ID_BUNDLE_ANNUAL: "PROD_annual" } };
  const base = event({ plan: "pro_bundle_annual", eventType: WebhookEventType.SubscriptionActivated, orderStatus: "active",
    periodStart: "2026-09-08", periodEnd: "2027-09-08", amount: "500.00" });
  base.data.orderMetadata = { ...base.data.orderMetadata, productId: "PROD_annual" };
  base.data.billingPeriod = "yearly";
  await expect(fulfillVerifiedWaffoEvent({ ...base, data: { ...base.data, amount: "49.00" } }, options))
    .rejects.toThrow(/payment does not match/);
  await expect(fulfillVerifiedWaffoEvent(base, options)).resolves.toMatchObject({ result: "granted" });
  expect(store.syncBundleSubscription).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    annual: true, switchFromMonthly: false, grantExport: true,
  }));
});
