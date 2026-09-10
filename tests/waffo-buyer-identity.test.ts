import { describe, expect, it } from "vitest";
import { Environment, WebhookEventType } from "@waffo/pancake-ts";

import { extractWaffoBuyerEmail } from "@/lib/waffo/buyer-identity";
import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";

function eventWithData(data: Record<string, unknown>): VerifiedWaffoEvent {
  return {
    id: "delivery-1",
    timestamp: "2026-09-10T00:00:00.000Z",
    eventType: WebhookEventType.OrderCompleted,
    eventId: "event-1",
    storeId: "store-1",
    storeName: "Store",
    mode: Environment.Prod,
    data: {
      orderId: "order-1",
      currency: "USD",
      amount: "19.00",
      taxAmount: "0.00",
      productName: "Starter",
      orderMetadata: {},
      ...data,
    },
  } as VerifiedWaffoEvent;
}

describe("Waffo buyer identity extraction", () => {
  it("reads only the verified SDK buyerEmail field", () => {
    expect(extractWaffoBuyerEmail(eventWithData({
      buyerEmail: " Buyer@Example.test ",
      metadata: { email: "attacker@example.test" },
    }))).toBe(" Buyer@Example.test ");
  });

  it("treats an empty buyerEmail as unavailable", () => {
    expect(extractWaffoBuyerEmail(eventWithData({ buyerEmail: "   " }))).toBeNull();
  });

  it("does not fall back to guessed email fields", () => {
    expect(extractWaffoBuyerEmail(eventWithData({
      email: "guessed@example.test",
      customerEmail: "guessed-too@example.test",
      metadata: { email: "also-guessed@example.test" },
    }))).toBeNull();
  });
});
