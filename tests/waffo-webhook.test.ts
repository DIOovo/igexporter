import { describe, expect, it, vi } from "vitest";
import {
  Environment,
  WebhookEventType,
  type WebhookEvent,
  type WebhookEventData,
} from "@waffo/pancake-ts";

import {
  dispatchWaffoEvent,
  verifyWaffoWebhook,
  type WaffoEventProcessor,
} from "@/lib/waffo/webhook";

const configuredProducts = {
  WAFFO_PRODUCT_ID_19: "PROD_starter_configured",
  WAFFO_PRODUCT_ID_39: "PROD_scale_configured",
  WAFFO_PRODUCT_ID_SCALE_149: "PROD_scale_pack_configured",
  WAFFO_PRODUCT_ID_SUBSCRIPTION_29: "PROD_subscription_config",
};

function event(
  eventType: string = WebhookEventType.OrderCompleted,
  metadata: Record<string, string> = {
    plan: "starter",
    productId: configuredProducts.WAFFO_PRODUCT_ID_19,
  },
): WebhookEvent<WebhookEventData> {
  return {
    id: "delivery-1",
    timestamp: "2026-09-02T12:00:00.000Z",
    eventType,
    eventId: "payment-1",
    storeId: "store-1",
    storeName: "Production store",
    mode: Environment.Prod,
    data: {
      orderId: "order-1",
      buyerEmail: "buyer@example.test",
      currency: "USD",
      amount: "19.00",
      taxAmount: "0.00",
      productName: "Starter Export Pack",
      orderMetadata: metadata,
    },
  };
}

describe("Waffo webhook verification and dispatch", () => {
  it("forces official verification to use PROD and rejects a TEST-mode event", () => {
    const verifier = vi.fn().mockReturnValue({
      ...event(),
      mode: Environment.Test,
    });

    expect(() => verifyWaffoWebhook("raw-body", "signature", "prod", verifier))
      .toThrow("Webhook mode does not match");
    expect(verifier).toHaveBeenCalledWith("raw-body", "signature", {
      environment: Environment.Prod,
    });
  });

  it("recognizes a verified one-time order from trusted order metadata", async () => {
    await expect(dispatchWaffoEvent(event(), {
      environment: configuredProducts,
    })).resolves.toEqual({
      status: "recognized_no_entitlement",
      purchase: {
        plan: "starter",
        rows: 3_000,
        billing: "one_time",
        repeatExports: "standard",
      },
    });
  });

  it.each([
    ["scale", configuredProducts.WAFFO_PRODUCT_ID_39, 8_000],
    ["scale_pack", configuredProducts.WAFFO_PRODUCT_ID_SCALE_149, 50_000],
  ] as const)("keeps %s bound to its own Waffo Product ID", async (plan, productId, rows) => {
    await expect(dispatchWaffoEvent(event(WebhookEventType.OrderCompleted, {
      plan,
      productId,
    }), { environment: configuredProducts })).resolves.toMatchObject({
      purchase: { plan, rows, billing: "one_time" },
    });
  });

  it.each([
    WebhookEventType.SubscriptionActivated,
    WebhookEventType.SubscriptionPaymentSucceeded,
    WebhookEventType.SubscriptionCanceled,
    WebhookEventType.SubscriptionPastDue,
  ])("recognizes subscription lifecycle event %s", async (eventType) => {
    const subscriptionEvent = event(eventType, {
      plan: "subscription",
      productId: configuredProducts.WAFFO_PRODUCT_ID_SUBSCRIPTION_29,
    });

    await expect(dispatchWaffoEvent(subscriptionEvent, {
      environment: configuredProducts,
    })).resolves.toMatchObject({
      status: "recognized_no_entitlement",
      purchase: {
        plan: "subscription",
        rows: 8_000,
        billing: "monthly",
        repeatExports: "unlimited",
      },
    });
  });

  it("does not recognize an unknown Product ID or mismatched plan", async () => {
    await expect(dispatchWaffoEvent(event(WebhookEventType.OrderCompleted, {
      plan: "starter",
      productId: "PROD_unknown",
    }), { environment: configuredProducts })).resolves.toEqual({
      status: "unknown_product_no_entitlement",
      purchase: null,
    });

    await expect(dispatchWaffoEvent(event(WebhookEventType.OrderCompleted, {
      plan: "scale",
      productId: configuredProducts.WAFFO_PRODUCT_ID_19,
    }), { environment: configuredProducts })).resolves.toEqual({
      status: "unknown_product_no_entitlement",
      purchase: null,
    });
  });

  it("ignores a verified but unsupported event", async () => {
    await expect(dispatchWaffoEvent(event(WebhookEventType.RefundSucceeded), {
      environment: configuredProducts,
    })).resolves.toEqual({ status: "ignored", purchase: null });
  });

  it("requires durable idempotency before fulfillment and suppresses duplicates", async () => {
    const handler = vi.fn();

    await expect(dispatchWaffoEvent(event(), {
      environment: configuredProducts,
      handlers: { orderCompleted: handler },
    })).rejects.toThrow("Durable Waffo webhook idempotency is required");
    expect(handler).not.toHaveBeenCalled();

    const processor: WaffoEventProcessor = {
      runOnce: vi.fn().mockResolvedValue("duplicate"),
    };
    await expect(dispatchWaffoEvent(event(), {
      environment: configuredProducts,
      handlers: { orderCompleted: handler },
      processor,
    })).resolves.toMatchObject({ status: "duplicate" });
    expect(processor.runOnce).toHaveBeenCalledWith("delivery-1", expect.any(Function));
    expect(handler).not.toHaveBeenCalled();
  });
});
