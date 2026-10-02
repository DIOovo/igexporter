import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import PricingPage, { metadata } from "@/app/pricing/page";
import { paidPlans, TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { pricingFaqItems, pricingFaqStructuredData } from "@/lib/pricing-faq";

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan, unavailable }: { plan: string; unavailable?: boolean }) =>
    createElement("button", { "data-checkout-plan": plan, disabled: unavailable }, plan),
}));

vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false }));

describe("independent Export and Tracking pricing page", () => {
  it("publishes the requested self-canonical metadata and both product lines", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));

    expect(metadata.title).toBe("Pricing — Export Packs & Unfollower Tracking");
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(String(metadata.alternates?.canonical)).toContain("/pricing");
    expect(html).toContain(">Pricing<");
    expect(html).toContain(paidPlans.starter.priceLabel);
    expect(html).toContain(paidPlans.scale_pack.priceLabel);
    expect(html).toContain(paidPlans.pro_49.name);
    for (const key of TRACKING_PAID_PLAN_KEYS) {
      expect(html).toContain(trackingPlans[key].name);
      expect(html).toContain(trackingPlans[key].priceLabel);
      expect(html).toContain(`data-checkout-plan=\"${key}\"`);
    }
    expect(html).not.toContain("Automatically checked every week");
    expect(html).not.toContain("provider credits");
  });

  it("uses one FAQ source for visible copy and FAQPage JSON-LD", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(pricingFaqStructuredData.mainEntity).toHaveLength(pricingFaqItems.length);
    for (const [index, item] of pricingFaqItems.entries()) {
      expect(html).toContain(item.question.replaceAll("'", "&#x27;"));
      expect(pricingFaqStructuredData.mainEntity[index]).toMatchObject({
        name: item.question,
        acceptedAnswer: { text: item.answer },
      });
    }
  });
});
