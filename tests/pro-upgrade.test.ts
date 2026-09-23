import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/billing/upgrade-pro/route";
import { getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { createProPlanChangeSession } from "@/lib/waffo/plan-change";

const subjectId = "11111111-1111-4111-8111-111111111111";
const referenceId = "22222222-2222-4222-8222-222222222222";
const originOrderId = "ORD_legacy_subscription";

const store = {
  findActiveLegacyWaffoSubscription: vi.fn(),
  createProPlanChangeReference: vi.fn(),
  attachCheckoutSession: vi.fn(),
};

vi.mock("@/lib/billing/identity", () => ({
  getOrCreateBillingIdentity: vi.fn(),
  billingCookieHeader: vi.fn(() => undefined),
}));
vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...original, getBillingStore: vi.fn() };
});
vi.mock("@/lib/waffo/plan-change", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/waffo/plan-change")>();
  return { ...original, createProPlanChangeSession: vi.fn() };
});

function request(body: unknown = {}) {
  return new Request("http://localhost/api/billing/upgrade-pro", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

describe("legacy Pro upgrade API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WAFFO_ENVIRONMENT", "prod");
    vi.mocked(getBillingStore).mockReturnValue(store as never);
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      subjectId, cookieSubjectId: subjectId, shouldSetCookie: false,
    });
    store.findActiveLegacyWaffoSubscription.mockResolvedValue({
      providerSubscriptionId: originOrderId,
      productKey: "subscription",
      status: "active",
      currentPeriodStart: "2026-09-01T00:00:00Z",
      currentPeriodEnd: "2026-10-01T00:00:00Z",
    });
    store.createProPlanChangeReference.mockResolvedValue(referenceId);
    vi.mocked(createProPlanChangeSession).mockResolvedValue({
      sessionId: "session-1", checkoutUrl: "https://pay.waffo.ai/change/session-1",
      expiresAt: "2026-09-22T23:00:00Z",
    });
  });

  it("uses the canonical subject and server-selected origin order, not browser fields", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(store.findActiveLegacyWaffoSubscription).toHaveBeenCalledWith(subjectId);
    expect(store.createProPlanChangeReference).toHaveBeenCalledWith(
      subjectId, originOrderId, "prod", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z",
    );
    expect(createProPlanChangeSession).toHaveBeenCalledWith(originOrderId, referenceId);
    expect(store.attachCheckoutSession).toHaveBeenCalledWith(referenceId, "session-1", "2026-09-22T23:00:00Z");
    expect(await response.json()).toEqual({
      checkoutUrl: "https://pay.waffo.ai/change/session-1", expiresAt: "2026-09-22T23:00:00Z",
    });
  });

  it("rejects an attacker-supplied order, product, price, or subject before Waffo", async () => {
    for (const body of [{ originOrderId: "ORD_other" }, { productId: "PROD_other" }, { price: 0 }, { billingSubjectId: "other" }]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(createProPlanChangeSession).not.toHaveBeenCalled();
  });

  it("does not create a plan change when the active Legacy period is unavailable", async () => {
    store.findActiveLegacyWaffoSubscription.mockResolvedValueOnce({
      providerSubscriptionId: originOrderId, productKey: "subscription", status: "active",
      currentPeriodStart: null, currentPeriodEnd: null,
    });
    expect((await POST(request())).status).toBe(409);
    expect(createProPlanChangeSession).not.toHaveBeenCalled();
  });
});
