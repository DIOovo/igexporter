import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import FollowerTrackerPage from "@/app/follower-tracker/page";
import { PricingSection } from "@/components/pricing-section";
import { paidPlans, PUBLIC_PAID_PLAN_KEYS } from "@/lib/pricing";

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan, label }: { plan: string; label: string }) =>
    createElement("button", { "data-checkout-plan": plan }, label),
}));

function pricingCards(html: string): string[] {
  const section = html.match(/<section id="pricing"[\s\S]*?<\/section>/)?.[0] ?? "";
  return section.match(/<article\b[\s\S]*?<\/article>/g) ?? [];
}

describe("Follower Tracker shared pricing", () => {
  it("renders the same five public plans, prices, allowances and billing types as home", () => {
    const home = pricingCards(renderToStaticMarkup(createElement(PricingSection)));
    const trackerHtml = renderToStaticMarkup(createElement(FollowerTrackerPage));
    const tracker = pricingCards(trackerHtml);
    expect(home).toHaveLength(5);
    expect(tracker).toHaveLength(5);
    for (const cards of [home, tracker]) {
      expect(cards[0]).toContain("Free");
      expect(cards[0]).toContain("$0");
      expect(cards[0]).toContain("No payment required");
      expect(cards[0]).toContain("Up to 500 follower rows");
      PUBLIC_PAID_PLAN_KEYS.forEach((key, index) => {
        const plan = paidPlans[key];
        expect(cards[index + 1]).toContain(plan.name);
        expect(cards[index + 1]).toContain(plan.priceLabel);
        expect(cards[index + 1]).toContain(plan.allowanceLabel);
        expect(cards[index + 1]).toContain(plan.billing === "monthly" ? "Monthly subscription" : "One-time payment");
      });
      expect(cards[3]).toContain("Valid for 12 months from purchase");
      expect(cards[4]).toContain("Completed CSV files stay available for 24 hours");
    }
    expect(trackerHtml).not.toMatch(/\$29|8,000 data rows\/month/);
    expect(trackerHtml.match(/Already purchased\?/g)).toHaveLength(1);
    expect(trackerHtml).toContain("Restore access");
  });

  it("keeps Tracker features and the existing Pro management slot in their correct cards", () => {
    const cards = pricingCards(renderToStaticMarkup(createElement(FollowerTrackerPage)));
    expect(cards[0]).toContain("Track 1 public account");
    expect(cards[0]).toContain('href="#follower-tracker-handle"');
    expect(cards[4]).toContain("Track multiple public accounts");
    expect(cards[4]).toContain("Export snapshot history to CSV");
    expect(cards[4]).toContain("Checking current plan");
    for (const [index, key] of ["starter", "scale", "scale_pack"].entries()) {
      expect(cards[index + 1]).toContain(`data-checkout-plan="${key}"`);
      expect(cards[index + 1]).not.toContain("Track multiple public accounts");
      expect(cards[index + 1]).not.toContain("Export snapshot history to CSV");
    }
  });
});
