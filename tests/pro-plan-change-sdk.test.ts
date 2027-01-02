import { ChangeTiming } from "@waffo/pancake-ts";
import { describe, expect, it, vi } from "vitest";

import { createAnnualPlanChangeSession, createProPlanChangeSession, type PlanChangeClient } from "@/lib/waffo/plan-change";

describe("merchant-issued Waffo plan-change SDK call", () => {
  it("uses native plan change, Immediate timing and delegates monetary proration", async () => {
    const create = vi.fn().mockResolvedValue({ sessionId: "s", checkoutUrl: "https://pay.waffo.ai/change/s", expiresAt: "2026-09-23T00:00:00Z" });
    const client = { checkout: { createPlanChangeSession: create } } as PlanChangeClient;
    const originOrderId = "ORD_legacy_subscription";
    const referenceId = "22222222-2222-4222-8222-222222222222";
    await createProPlanChangeSession(originOrderId, referenceId, {
      client,
      environment: {
        WAFFO_ENVIRONMENT: "prod", WAFFO_PRODUCT_ID_PRO_49: "PROD_target",
        WAFFO_PRODUCT_ID_SUBSCRIPTION_29: "PROD_legacy", SITE_URL: "https://igfollowerexporter.com",
      },
    });
    expect(create).toHaveBeenCalledOnce();
    const [params, options] = create.mock.calls[0];
    expect(params).toMatchObject({
      originOrderId, productId: "PROD_target", currency: "USD",
      changeTiming: ChangeTiming.Immediate,
      metadata: { checkoutRef: referenceId, sourcePlan: "subscription", targetPlan: "pro_49" },
    });
    expect(params).not.toHaveProperty("changeAmount");
    expect(params).not.toHaveProperty("changeCreditAmount");
    expect(options).toEqual({ idempotencyKey: `plan-change-${referenceId}` });
  });
});

it("requests Waffo confirmation for the annual switch at the end of the paid monthly period", async () => {
  const create = vi.fn().mockResolvedValue({ sessionId: "switch-session" });
  await createAnnualPlanChangeSession("ORD_monthly", "annual-switch-ref", {
    client: { checkout: { createPlanChangeSession: create } },
    environment: {
      WAFFO_ENVIRONMENT: "prod", WAFFO_PRODUCT_ID_BUNDLE_PRO: "PROD_monthly",
      WAFFO_PRODUCT_ID_BUNDLE_ANNUAL: "PROD_annual", SITE_URL: "https://igfollowerexporter.com",
    },
  });
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    originOrderId: "ORD_monthly", productId: "PROD_annual", changeTiming: ChangeTiming.NextPeriod,
    metadata: expect.objectContaining({ plan: "pro_bundle_annual", sourcePlan: "pro_bundle" }),
  }), { idempotencyKey: "plan-change-annual-switch-ref" });
});
