import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Environment, WebhookEventType } from "@waffo/pancake-ts";

import { POST } from "@/app/api/webhooks/waffo/route";
import { fulfillVerifiedWaffoEvent } from "@/lib/waffo/fulfillment";
import { verifyWaffoWebhook } from "@/lib/waffo/webhook";

vi.mock("@/lib/waffo/webhook", () => ({
  WAFFO_SIGNATURE_HEADER: "x-waffo-signature",
  verifyWaffoWebhook: vi.fn(),
}));
vi.mock("@/lib/waffo/fulfillment", () => ({
  fulfillVerifiedWaffoEvent: vi.fn(),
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
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(verifyWaffoWebhook).mockReturnValue(verifiedEvent);
    vi.mocked(fulfillVerifiedWaffoEvent).mockResolvedValue({ result: "granted", plan: "starter" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires the official signature header", async () => {
    const response = await POST(webhookRequest("{}"));

    expect(response.status).toBe(401);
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
    expect(fulfillVerifiedWaffoEvent).toHaveBeenCalledWith(verifiedEvent, { reportAnalytics: true });
    expect(await response.json()).toEqual({
      received: true,
      result: "granted",
    });
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    expect(logged).not.toContain(verifiedEvent.data.buyerEmail);
  });

  it("fails closed when signature verification fails", async () => {
    vi.mocked(verifyWaffoWebhook).mockImplementation(() => {
      throw new Error("invalid signature");
    });

    const response = await POST(webhookRequest("{}", "invalid"));

    expect(response.status).toBe(401);
    expect(fulfillVerifiedWaffoEvent).not.toHaveBeenCalled();
  });

  it("returns a retryable error when a future handler fails", async () => {
    const error = new Error("fulfillment failed");
    vi.mocked(fulfillVerifiedWaffoEvent).mockRejectedValue(error);

    const response = await POST(webhookRequest("{}", "t=1,v1=signature"));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "WEBHOOK_PROCESSING_FAILED" },
    });
    expect(console.error).toHaveBeenCalledWith("Waffo webhook fulfillment failed", error);
  });

  it("includes the original message only in a development response", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.mocked(fulfillVerifiedWaffoEvent).mockRejectedValue(new Error("checkout reference missing"));

    const response = await POST(webhookRequest("{}", "t=1,v1=signature"));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: "WEBHOOK_PROCESSING_FAILED",
        message: "checkout reference missing",
      },
    });
  });
});
