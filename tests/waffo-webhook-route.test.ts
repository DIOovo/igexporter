import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Environment, WebhookEventType } from "@waffo/pancake-ts";

import { POST } from "@/app/api/webhooks/waffo/route";
import {
  dispatchWaffoEvent,
  verifyWaffoWebhook,
} from "@/lib/waffo/webhook";

vi.mock("@/lib/waffo/webhook", () => ({
  WAFFO_SIGNATURE_HEADER: "x-waffo-signature",
  dispatchWaffoEvent: vi.fn(),
  verifyWaffoWebhook: vi.fn(),
}));

const verifiedEvent = {
  id: "delivery-1",
  timestamp: "2026-09-02T12:00:00.000Z",
  eventType: WebhookEventType.OrderCompleted,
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
    orderMetadata: { plan: "starter", productId: "PROD_starter_configured" },
  },
};

function webhookRequest(rawBody: string, signature?: string): Request {
  return new Request("http://localhost/api/webhooks/waffo", {
    method: "POST",
    headers: signature ? { "X-Waffo-Signature": signature } : undefined,
    body: rawBody,
  });
}

describe("POST /api/webhooks/waffo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WAFFO_ENVIRONMENT", "prod");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.mocked(verifyWaffoWebhook).mockReturnValue(verifiedEvent);
    vi.mocked(dispatchWaffoEvent).mockResolvedValue({
      status: "recognized_no_entitlement",
      purchase: {
        plan: "starter",
        rows: 3_000,
        billing: "one_time",
        repeatExports: "standard",
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires the official signature header", async () => {
    const response = await POST(webhookRequest("{}"));

    expect(response.status).toBe(400);
    expect(verifyWaffoWebhook).not.toHaveBeenCalled();
  });

  it("fails closed when the Waffo environment is not explicitly configured", async () => {
    vi.stubEnv("WAFFO_ENVIRONMENT", "");

    const response = await POST(webhookRequest("{}", "t=1,v1=signature"));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: { code: "PAYMENT_NOT_CONFIGURED" },
    });
    expect(verifyWaffoWebhook).not.toHaveBeenCalled();
  });

  it("passes the exact raw body to Production verification before dispatch", async () => {
    const rawBody = '{ "intentionally":  "not-reformatted" }';
    const response = await POST(webhookRequest(rawBody, "t=1,v1=signature"));

    expect(response.status).toBe(200);
    expect(verifyWaffoWebhook).toHaveBeenCalledWith(
      rawBody,
      "t=1,v1=signature",
      "prod",
    );
    expect(dispatchWaffoEvent).toHaveBeenCalledWith(verifiedEvent);
    expect(await response.json()).toEqual({
      received: true,
      result: "recognized_no_entitlement",
    });
  });

  it("fails closed when signature verification fails", async () => {
    vi.mocked(verifyWaffoWebhook).mockImplementation(() => {
      throw new Error("invalid signature");
    });

    const response = await POST(webhookRequest("{}", "invalid"));

    expect(response.status).toBe(401);
    expect(dispatchWaffoEvent).not.toHaveBeenCalled();
  });

  it("returns a retryable error when a future handler fails", async () => {
    vi.mocked(dispatchWaffoEvent).mockRejectedValue(new Error("fulfillment failed"));

    const response = await POST(webhookRequest("{}", "t=1,v1=signature"));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "WEBHOOK_PROCESSING_FAILED" },
    });
  });
});
