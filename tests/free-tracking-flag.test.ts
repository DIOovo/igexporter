import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getPricingFaqItems, getPricingFaqStructuredData } from "@/lib/pricing-faq";
import { getFollowerTrackerFaqItems, getFollowerTrackerStructuredData } from "@/lib/follower-tracker/faq";
import { getUnfollowerTrackerFaqItems, getUnfollowerTrackerStructuredData } from "@/lib/unfollower-tracker/faq";
import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { trackingPlans, TRACKING_PAID_PLAN_KEYS } from "@/lib/pricing";

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan }: { plan: string }) => createElement("button", null, plan),
}));
vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false }));

beforeEach(() => { vi.clearAllMocks(); });

function pricingCards(html: string): string[] {
  const section = html.match(/<section id="tracking-pricing"[\s\S]*?<\/section>/)?.[0] ?? "";
  return section.match(/<article\b[\s\S]*?<\/article>/g) ?? [];
}

describe("free_tracking_enabled feature flag", () => {
  describe("4 ON/OFF combos for pricing FAQ", () => {
    it("export=ON tracking=ON: both free plans mentioned", () => {
      const items = getPricingFaqItems(true, true);
      const freeAnswer = items.find((i) => i.question === "Is there a free plan?")?.answer ?? "";
      expect(freeAnswer).toContain("10 Export Credits");
      expect(freeAnswer).toContain("Tracking Free");
      const diffAnswer = items.find((i) => i.question === "What's the difference between Export and Tracking?")?.answer ?? "";
      expect(diffAnswer).toContain("Tracking Free");
    });

    it("export=ON tracking=OFF: only export free mentioned", () => {
      const items = getPricingFaqItems(true, false);
      const freeAnswer = items.find((i) => i.question === "Is there a free plan?")?.answer ?? "";
      expect(freeAnswer).toContain("10 Export Credits");
      expect(freeAnswer).toContain("New Tracking access requires a paid plan");
      expect(freeAnswer).not.toContain("Tracking Free includes");
      const diffAnswer = items.find((i) => i.question === "What's the difference between Export and Tracking?")?.answer ?? "";
      expect(diffAnswer).not.toContain("Tracking Free");
    });

    it("export=OFF tracking=ON: only tracking free mentioned", () => {
      const items = getPricingFaqItems(false, true);
      const freeAnswer = items.find((i) => i.question === "Is there a free plan?")?.answer ?? "";
      expect(freeAnswer).toContain("Tracking Free");
      expect(freeAnswer).toContain("New Export access requires a paid plan");
      expect(freeAnswer).not.toContain("10 Export Credits");
    });

    it("export=OFF tracking=OFF: no free plans", () => {
      const items = getPricingFaqItems(false, false);
      const freeAnswer = items.find((i) => i.question === "Is there a free plan?")?.answer ?? "";
      expect(freeAnswer).toContain("New Export and Tracking access require a paid plan");
      expect(freeAnswer).not.toContain("10 Export Credits");
      expect(freeAnswer).not.toContain("Tracking Free includes");
    });
  });

  describe("pricing FAQ structured data matches FAQ items", () => {
    it.each([
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ] as const)("structured data answers match items for export=%s tracking=%s", (exportEnabled, trackingEnabled) => {
      const items = getPricingFaqItems(exportEnabled, trackingEnabled);
      const sd = getPricingFaqStructuredData(exportEnabled, trackingEnabled);
      expect(sd.mainEntity.map((item) => item.acceptedAnswer.text)).toEqual(items.map((item) => item.answer));
    });
  });

  describe("Follower Tracker FAQ and structured data", () => {
    it("replaces free answer when tracking flag is off", () => {
      const onItems = getFollowerTrackerFaqItems(true);
      const offItems = getFollowerTrackerFaqItems(false);
      const onAnswer = onItems.find((i) => i.question === "Is the Instagram follower tracker free?")?.answer ?? "";
      const offAnswer = offItems.find((i) => i.question === "Is the Instagram follower tracker free?")?.answer ?? "";
      expect(onAnswer).toContain("track one public account for free");
      expect(offAnswer).toContain("paid Tracking plan is required");
      expect(offAnswer).toContain("Existing tracked accounts remain viewable");
    });

    it("structured data uses conditional FAQ items", () => {
      const sd = getFollowerTrackerStructuredData(false);
      const freeQ = sd.mainEntity.find((item) => item.name === "Is the Instagram follower tracker free?");
      expect(freeQ?.acceptedAnswer.text).toContain("paid Tracking plan is required");
    });
  });

  describe("Unfollower Tracker FAQ and structured data", () => {
    it("replaces free answer when tracking flag is off", () => {
      const onItems = getUnfollowerTrackerFaqItems(true);
      const offItems = getUnfollowerTrackerFaqItems(false);
      const onAnswer = onItems.find((i) => i.question === "Is there a free way to see who unfollowed me?")?.answer ?? "";
      const offAnswer = offItems.find((i) => i.question === "Is there a free way to see who unfollowed me?")?.answer ?? "";
      expect(onAnswer).toContain("Tracking Free records");
      expect(offAnswer).toContain("paid Tracking plan is required");
      expect(offAnswer).not.toContain("Tracking Free records");
    });

    it("structured data uses conditional FAQ items", () => {
      const sd = getUnfollowerTrackerStructuredData(false);
      const faqEntry = sd.find((entry) => entry["@type"] === "FAQPage");
      const freeQ = faqEntry?.mainEntity?.find((item) => item.name === "Is there a free way to see who unfollowed me?");
      expect(freeQ?.acceptedAnswer.text).toContain("paid Tracking plan is required");
    });
  });

  describe("TrackingPricingSection card count", () => {
    it("shows 5 cards when freeEnabled is true", () => {
      const cards = pricingCards(renderToStaticMarkup(createElement(TrackingPricingSection, { freeEnabled: true })));
      expect(cards).toHaveLength(5);
      expect(cards[0]).toContain(trackingPlans.tracking_free.name);
    });

    it("shows 4 paid-only cards when freeEnabled is false", () => {
      const cards = pricingCards(renderToStaticMarkup(createElement(TrackingPricingSection, { freeEnabled: false })));
      expect(cards).toHaveLength(4);
      expect(cards.join("")).not.toContain(trackingPlans.tracking_free.name);
      TRACKING_PAID_PLAN_KEYS.forEach((key, index) => {
        expect(cards[index]).toContain(trackingPlans[key].name);
      });
    });
  });
});
