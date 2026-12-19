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

vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false, isBundleCheckoutEnabled: () => false }));

vi.mock("@/lib/free-tracking", () => ({ getFreeTrackingEnabled: () => Promise.resolve(true) }));

function pricingCards(html: string): string[] {
  const section = html.match(/<section id="tracking-pricing"[\s\S]*?<\/section>/)?.[0] ?? "";
  return section.match(/<article\b[\s\S]*?<\/article>/g) ?? [];
}

describe("Follower Tracker shared Tracking pricing", () => {
  it("renders the same five Tracking plans from the shared source", async () => {
    const shared = pricingCards(renderToStaticMarkup(createElement(TrackingPricingSection)));
    const trackerHtml = renderToStaticMarkup(await FollowerTrackerPage());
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

  it("keeps free quantity tracking and disables unconfigured paid checkout", async () => {
    const cards = pricingCards(renderToStaticMarkup(await FollowerTrackerPage()));
    expect(cards[0]).toContain('href="#follower-tracker-handle"');
    expect(cards[0]).toContain("net gain or loss");
    for (const [index, key] of TRACKING_PAID_PLAN_KEYS.entries()) {
      expect(cards[index + 1]).toContain(`data-checkout-plan="${key}"`);
      expect(cards[index + 1]).toContain("disabled");
    }
  });

  it("hides the free card when freeEnabled is false", () => {
    const cards = pricingCards(
      renderToStaticMarkup(createElement(TrackingPricingSection, { freeEnabled: false })),
    );
    expect(cards).toHaveLength(4);
    for (const [index, key] of TRACKING_PAID_PLAN_KEYS.entries()) {
      expect(cards[index]).toContain(trackingPlans[key].name);
      expect(cards[index]).toContain(trackingPlans[key].priceLabel);
    }
    expect(cards.join("")).not.toContain(trackingPlans.tracking_free.name);
  });

  it("shows the free card when freeEnabled is true", () => {
    const cards = pricingCards(
      renderToStaticMarkup(createElement(TrackingPricingSection, { freeEnabled: true })),
    );
    expect(cards).toHaveLength(5);
    expect(cards[0]).toContain(trackingPlans.tracking_free.name);
  });

  it("adjusts the subheading text based on freeEnabled", () => {
    const onHtml = renderToStaticMarkup(createElement(TrackingPricingSection, { freeEnabled: true }));
    expect(onHtml).toContain("Free count history stays lightweight.");
    const offHtml = renderToStaticMarkup(createElement(TrackingPricingSection, { freeEnabled: false }));
    expect(offHtml).not.toContain("Free count history stays lightweight.");
    expect(offHtml).toContain("Paid plans unlock identity-level comparison");
  });
});
