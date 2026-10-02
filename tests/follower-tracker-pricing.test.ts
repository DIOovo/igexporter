import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import FollowerTrackerPage from "@/app/follower-tracker/page";
import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan, label, unavailable }: { plan: string; label: string; unavailable?: boolean }) =>
    createElement("button", { "data-checkout-plan": plan, disabled: unavailable }, label),
}));

vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false }));

function pricingCards(html: string): string[] {
  const section = html.match(/<section id="tracking-pricing"[\s\S]*?<\/section>/)?.[0] ?? "";
  return section.match(/<article\b[\s\S]*?<\/article>/g) ?? [];
}

describe("Follower Tracker shared Tracking pricing", () => {
  it("renders the same five Tracking plans from the shared source", () => {
    const shared = pricingCards(renderToStaticMarkup(createElement(TrackingPricingSection)));
    const trackerHtml = renderToStaticMarkup(createElement(FollowerTrackerPage));
    const tracker = pricingCards(trackerHtml);
    expect(shared).toHaveLength(5);
    expect(tracker).toHaveLength(5);
    for (const cards of [shared, tracker]) {
      expect(cards[0]).toContain(trackingPlans.tracking_free.name);
      expect(cards[0]).toContain("Follower-count history");
      TRACKING_PAID_PLAN_KEYS.forEach((key, index) => {
        expect(cards[index + 1]).toContain(trackingPlans[key].name);
        expect(cards[index + 1]).toContain(trackingPlans[key].priceLabel);
        expect(cards[index + 1]).toContain(trackingPlans[key].capacityLabel);
      });
    }
    expect(trackerHtml).not.toContain("Starter Export Pack");
    expect(trackerHtml.match(/Already purchased\?/g)).toHaveLength(1);
  });

  it("keeps free quantity tracking and disables unconfigured paid checkout", () => {
    const cards = pricingCards(renderToStaticMarkup(createElement(FollowerTrackerPage)));
    expect(cards[0]).toContain('href="#follower-tracker-handle"');
    expect(cards[0]).toContain("net gain or loss");
    for (const [index, key] of TRACKING_PAID_PLAN_KEYS.entries()) {
      expect(cards[index + 1]).toContain(`data-checkout-plan="${key}"`);
      expect(cards[index + 1]).toContain("disabled");
    }
  });
});
