import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/checkout/route";
import { getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { BundleCheckoutConflict } from "@/lib/billing/store";
import { createAnnualPlanChangeSession } from "@/lib/waffo/plan-change";
import { createWaffoCheckout } from "@/lib/waffo/checkout";
import {
  WaffoConfigurationError,
  WaffoPlanUnavailableError,
} from "@/lib/waffo/config";

vi.mock("@/lib/waffo/checkout", () => ({
  createWaffoCheckout: vi.fn(),
}));

vi.mock("@/lib/waffo/plan-change", () => ({ createAnnualPlanChangeSession: vi.fn() }));

const billingStore = {
  createAnnualMembershipCheckout: vi.fn(),
  ensureBillingSubject: vi.fn(),
  createCheckoutReference: vi.fn(),
  attachCheckoutSession: vi.fn(),
  markCheckoutStatus: vi.fn(),
};

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...original, getBillingStore: vi.fn(() => billingStore) };
});

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn().mockResolvedValue({
    cookieSubjectId: "e02b3e12-9062-48d9-b769-2cffb176dd8a",
    subjectId: "e02b3e12-9062-48d9-b769-2cffb176dd8a",
    shouldSetCookie: true,
  }),
  billingCookieHeader: vi.fn().mockReturnValue("billing=test; HttpOnly"),
}));

function checkoutRequest(body: unknown): Request {
  return new Request("http://localhost/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WAFFO_ENVIRONMENT", "prod");
    vi.stubEnv("WAFFO_BUNDLE_PRO_ENABLED", "false");
    vi.stubEnv("WAFFO_BUNDLE_ANNUAL_ENABLED", "false");
    billingStore.createCheckoutReference.mockResolvedValue("checkout-reference-1");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(createWaffoCheckout).mockResolvedValue({
      sessionId: "session-production",
      checkoutUrl: "https://pay.waffo.ai/production-session",
      expiresAt: "2026-09-02T12:00:00.000Z",
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each(["starter", "scale", "scale_pack", "subscription", "pro_49"] as const)(
    "accepts the whitelisted %s plan",
    async (plan) => {
      const response = await POST(checkoutRequest({
        plan,
        productId: "attacker-product",
        currency: "EUR",
        price: "0.01",
        rows: 999_999,
      }));

      expect(response.status).toBe(200);
      expect(createWaffoCheckout).toHaveBeenCalledWith(plan, "checkout-reference-1", { analyticsMetadata: {} });
      expect(await response.json()).toEqual({
        checkoutUrl: "https://pay.waffo.ai/production-session",
        expiresAt: "2026-09-02T12:00:00.000Z",
      });
    },
  );

  it("creates checkout references against the canonical subject for an alias cookie", async () => {
    const canonicalSubjectId = "11111111-1111-4111-8111-111111111111";
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValueOnce({
      cookieSubjectId: "22222222-2222-4222-8222-222222222222",
      subjectId: canonicalSubjectId,
      shouldSetCookie: true,
    });

    const response = await POST(checkoutRequest({ plan: "starter" }));

    expect(response.status).toBe(200);
    expect(billingStore.createCheckoutReference).toHaveBeenCalledWith(
      canonicalSubjectId,
      "starter",
      "prod",
    );
  });

  it("rejects an unknown plan before calling Waffo", async () => {
    const response = await POST(checkoutRequest({ plan: "attacker-plan" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "INVALID_PLAN" } });
    expect(createWaffoCheckout).not.toHaveBeenCalled();
  });

  it("allows only the combined subscription and existing one-time purchases once enabled", async () => {
    vi.stubEnv("WAFFO_BUNDLE_PRO_ENABLED", "true");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_PRO", "PROD_combined");
    for (const plan of ["pro_bundle", "pro_49"]) {
      expect((await POST(checkoutRequest({ plan }))).status).toBe(200);
      expect(createWaffoCheckout).toHaveBeenLastCalledWith("pro_bundle", "checkout-reference-1", { analyticsMetadata: {} });
    }
    expect((await POST(checkoutRequest({ plan: "tracking_pro" }))).status).toBe(400);
    expect((await POST(checkoutRequest({ plan: "starter" }))).status).toBe(200);
    expect(createWaffoCheckout).toHaveBeenLastCalledWith("starter", "checkout-reference-1", { analyticsMetadata: {} });
  });

  it("routes an eligible monthly subscriber to a Waffo plan change without creating a new purchase", async () => {
    vi.stubEnv("WAFFO_BUNDLE_PRO_ENABLED", "true");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_PRO", "PROD_combined");
    vi.stubEnv("WAFFO_BUNDLE_ANNUAL_ENABLED", "true");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_ANNUAL", "PROD_annual");
    billingStore.createAnnualMembershipCheckout.mockResolvedValueOnce({ id: "switch-ref", originOrderId: "ORD_monthly" });
    vi.mocked(createAnnualPlanChangeSession).mockResolvedValueOnce({
      sessionId: "change-session", checkoutUrl: "https://pancake.waffo.ai/store/store/change/change-session",
      expiresAt: "2026-09-02T12:00:00.000Z",
    });
    const response = await POST(checkoutRequest({ plan: "pro_bundle_annual", originOrderId: "ORD_untrusted" }));
    expect(response.status).toBe(200);
    expect(createAnnualPlanChangeSession).toHaveBeenCalledWith("ORD_monthly", "switch-ref");
    expect(createWaffoCheckout).not.toHaveBeenCalled();
    expect(billingStore.createCheckoutReference).not.toHaveBeenCalled();
  });

  it("uses the annual product for a new customer and blocks it when disabled", async () => {
    vi.stubEnv("WAFFO_BUNDLE_PRO_ENABLED", "true");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_PRO", "PROD_combined");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_ANNUAL", "PROD_annual");
    expect((await POST(checkoutRequest({ plan: "pro_bundle_annual" }))).status).toBe(400);
    expect(billingStore.createAnnualMembershipCheckout).not.toHaveBeenCalled();
    vi.stubEnv("WAFFO_BUNDLE_ANNUAL_ENABLED", "true");
    billingStore.createAnnualMembershipCheckout.mockResolvedValueOnce({ id: "annual-ref", originOrderId: null });
    expect((await POST(checkoutRequest({ plan: "pro_bundle_annual" }))).status).toBe(200);
    expect(createWaffoCheckout).toHaveBeenCalledWith("pro_bundle_annual", "annual-ref", { analyticsMetadata: {} });
    expect(createAnnualPlanChangeSession).not.toHaveBeenCalled();
  });

  it("keeps the combined checkout closed without a distinct Waffo product", async () => {
    vi.stubEnv("WAFFO_BUNDLE_PRO_ENABLED", "true");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_PRO", "PROD_old");
    vi.stubEnv("WAFFO_PRODUCT_ID_PRO_49", "PROD_old");
    expect((await POST(checkoutRequest({ plan: "pro_bundle" }))).status).toBe(400);
    expect(createWaffoCheckout).not.toHaveBeenCalled();
  });

  it("does not open a Waffo session when another membership is active", async () => {
    vi.stubEnv("WAFFO_BUNDLE_PRO_ENABLED", "true");
    vi.stubEnv("WAFFO_PRODUCT_ID_BUNDLE_PRO", "PROD_combined");
    billingStore.createCheckoutReference.mockRejectedValueOnce(new BundleCheckoutConflict("MEMBERSHIP_ALREADY_EXISTS"));
    const response = await POST(checkoutRequest({ plan: "pro_bundle" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: "MEMBERSHIP_ALREADY_EXISTS" } });
    expect(createWaffoCheckout).not.toHaveBeenCalled();
  });

  it("returns safe configuration and environment errors", async () => {
    vi.mocked(createWaffoCheckout).mockRejectedValueOnce(new WaffoConfigurationError());
    const missing = await POST(checkoutRequest({ plan: "subscription" }));
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({ error: { code: "PAYMENT_NOT_CONFIGURED" } });

    vi.mocked(createWaffoCheckout).mockRejectedValueOnce(new WaffoPlanUnavailableError());
    const unavailable = await POST(checkoutRequest({ plan: "test" }));
    expect(unavailable.status).toBe(400);
    expect(await unavailable.json()).toEqual({ error: { code: "INVALID_PLAN" } });
  });

  it("returns a safe error when the Waffo SDK fails", async () => {
    vi.mocked(createWaffoCheckout).mockRejectedValue(
      new Error("upstream detail that must not reach the browser"),
    );

    const response = await POST(checkoutRequest({ plan: "starter" }));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: { code: "CHECKOUT_CREATION_FAILED" },
    });
    expect(console.error).toHaveBeenCalledWith(
      "Waffo checkout creation failed",
      { errorType: "Error" },
    );
  });
});
