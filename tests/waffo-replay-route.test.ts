import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/debug/waffo-replay/route";
import { BillingConfigurationError } from "@/lib/billing/store";
import { fulfillVerifiedWaffoEvent } from "@/lib/waffo/fulfillment";

vi.mock("@/lib/waffo/fulfillment", () => ({
  fulfillVerifiedWaffoEvent: vi.fn(),
}));

function request(secret?: string) {
  return new Request("http://localhost/api/debug/waffo-replay", {
    method: "POST",
    headers: secret ? { "x-debug-secret": secret } : undefined,
  });
}

describe("POST /api/debug/waffo-replay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DEBUG_WAFFO_REPLAY_SECRET", "long-random-debug-secret");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(fulfillVerifiedWaffoEvent).mockResolvedValue({
      result: "granted",
      plan: "starter",
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("fails closed when the server secret is not configured", async () => {
    vi.stubEnv("DEBUG_WAFFO_REPLAY_SECRET", "");

    const response = await POST(request("long-random-debug-secret"));

    expect(response.status).toBe(503);
    expect(fulfillVerifiedWaffoEvent).not.toHaveBeenCalled();
  });

  it("rejects a missing or incorrect debug secret", async () => {
    const missing = await POST(request());
    const incorrect = await POST(request("wrong-secret"));

    expect(missing.status).toBe(401);
    expect(incorrect.status).toBe(401);
    expect(await missing.json()).toEqual({ error: { code: "UNAUTHORIZED" } });
    expect(fulfillVerifiedWaffoEvent).not.toHaveBeenCalled();
  });

  it("passes the captured event unchanged to the existing fulfillment pipeline", async () => {
    const response = await POST(request("long-random-debug-secret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      replayed: true,
      result: "granted",
      plan: "starter",
    });
    expect(fulfillVerifiedWaffoEvent).toHaveBeenCalledTimes(1);
    expect(fulfillVerifiedWaffoEvent).toHaveBeenCalledWith({
      id: "PAY_1bcUyACnfBqsvuTMBy5PYf",
      eventId: "PAY_1bcUyACnfBqsvuTMBy5PYf",
      eventType: "order.completed",
      mode: "prod",
      storeId: "STO_6GGTmVzLrgYF2EgWFRdezt",
      data: {
        amount: "1.00",
        currency: "USD",
        orderId: "ORD_41oV7VlqFuWc5q4Rw8aEmm",
        orderStatus: "completed",
        paymentStatus: "succeeded",
        orderMerchantExternalId: "85dab4f0-905f-4853-aa9c-d8661d6695ac",
        orderMetadata: {
          plan: "starter",
          checkoutRef: "85dab4f0-905f-4853-aa9c-d8661d6695ac",
          environment: "prod",
          integration: "igfollowerexporter",
          productId: "PROD_7gTEzxSGtlOk9n06zlhX80",
        },
      },
    });
  });

  it("returns the fulfillment error to an authorized debugger", async () => {
    const error = new Error("Verified Waffo checkout reference is not trusted.");
    vi.mocked(fulfillVerifiedWaffoEvent).mockRejectedValue(error);

    const response = await POST(request("long-random-debug-secret"));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: "WAFFO_REPLAY_FAILED",
        message: error.message,
      },
    });
    expect(console.error).toHaveBeenCalledWith("Waffo debug replay failed", error);
  });

  it("makes an unrecognized captured event an explicit no-write diagnostic", async () => {
    vi.mocked(fulfillVerifiedWaffoEvent).mockResolvedValue({ result: "ignored", plan: null });

    const response = await POST(request("long-random-debug-secret"));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      replayed: true,
      result: "ignored",
      plan: null,
      diagnostic: {
        code: "CAPTURED_EVENT_NOT_RECOGNIZED",
        message: "The existing fulfillment rules did not recognize the captured event. No billing data was changed.",
      },
    });
  });

  it("keeps configuration errors generic", async () => {
    vi.mocked(fulfillVerifiedWaffoEvent).mockRejectedValue(new BillingConfigurationError());

    const response = await POST(request("long-random-debug-secret"));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: { code: "PAYMENT_NOT_CONFIGURED" } });
  });
});
