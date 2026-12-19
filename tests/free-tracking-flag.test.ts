import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getPricingFaqItems, getPricingFaqStructuredData } from "@/lib/pricing-faq";
import { getFollowerTrackerFaqItems, getFollowerTrackerStructuredData, getFollowerTrackerDescription } from "@/lib/follower-tracker/faq";
import { getUnfollowerTrackerFaqItems, getUnfollowerTrackerStructuredData } from "@/lib/unfollower-tracker/faq";
import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { trackingPlans, TRACKING_PAID_PLAN_KEYS } from "@/lib/pricing";

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan }: { plan: string }) => createElement("button", null, plan),
}));
vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false, isBundleCheckoutEnabled: () => false }));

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
      expect(freeAnswer).toContain("20 Export Credits");
      expect(freeAnswer).toContain("Tracking Free");
      const diffAnswer = items.find((i) => i.question === "What's the difference between Export and Tracking?")?.answer ?? "";
      expect(diffAnswer).toContain("Tracking Free");
    });

    it("export=ON tracking=OFF: only export free mentioned", () => {
      const items = getPricingFaqItems(true, false);
      const freeAnswer = items.find((i) => i.question === "Is there a free plan?")?.answer ?? "";
      expect(freeAnswer).toContain("20 Export Credits");
      expect(freeAnswer).toContain("New Tracking access requires a paid plan");
      expect(freeAnswer).toContain("view their follower-count history but cannot create new snapshots");
      expect(freeAnswer).not.toContain("Tracking Free includes");
      const diffAnswer = items.find((i) => i.question === "What's the difference between Export and Tracking?")?.answer ?? "";
      expect(diffAnswer).not.toContain("Tracking Free");
    });

    it("export=OFF tracking=ON: only tracking free mentioned", () => {
      const items = getPricingFaqItems(false, true);
      const freeAnswer = items.find((i) => i.question === "Is there a free plan?")?.answer ?? "";
      expect(freeAnswer).toContain("Tracking Free");
      expect(freeAnswer).toContain("New Export access requires a paid plan");
      expect(freeAnswer).toContain("Existing Export Credits remain available until used or expired");
      expect(freeAnswer).not.toContain("20 Export Credits");
    });

    it("export=OFF tracking=OFF: free plan question is removed entirely", () => {
      const items = getPricingFaqItems(false, false);
      const freeQ = items.find((i) => i.question === "Is there a free plan?");
      expect(freeQ).toBeUndefined();
      expect(items.every((i) => i.question !== "Is there a free plan?")).toBe(true);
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
    it("removes free question when tracking flag is off", () => {
      const onItems = getFollowerTrackerFaqItems(true);
      const offItems = getFollowerTrackerFaqItems(false);
      const onQ = onItems.find((i) => i.question === "Is the Instagram follower tracker free?");
      const offQ = offItems.find((i) => i.question === "Is the Instagram follower tracker free?");
      expect(onQ).toBeDefined();
      expect(onQ?.answer).toContain("track one public account for free");
      expect(offQ).toBeUndefined();
    });

    it("structured data excludes free question when tracking is off", () => {
      const sdOn = getFollowerTrackerStructuredData(true);
      const sdOff = getFollowerTrackerStructuredData(false);
      expect(sdOn.mainEntity.find((item) => item.name === "Is the Instagram follower tracker free?")).toBeDefined();
      expect(sdOff.mainEntity.find((item) => item.name === "Is the Instagram follower tracker free?")).toBeUndefined();
    });

    it("strips 'for free' from meta description when tracking is off", () => {
      expect(getFollowerTrackerDescription(true)).toContain("for free.");
      expect(getFollowerTrackerDescription(false)).not.toContain("for free");
      expect(getFollowerTrackerDescription(false)).toContain("See growth, drops and historical changes.");
    });
  });

  describe("Unfollower Tracker FAQ and structured data", () => {
    it("removes free question when tracking flag is off", () => {
      const onItems = getUnfollowerTrackerFaqItems(true);
      const offItems = getUnfollowerTrackerFaqItems(false);
      const onQ = onItems.find((i) => i.question === "Is there a free way to see who unfollowed me?");
      const offQ = offItems.find((i) => i.question === "Is there a free way to see who unfollowed me?");
      expect(onQ).toBeDefined();
      expect(onQ?.answer).toContain("Tracking Free records");
      expect(offQ).toBeUndefined();
    });

    it("structured data excludes free question when tracking is off", () => {
      const sdOn = getUnfollowerTrackerStructuredData(true);
      const sdOff = getUnfollowerTrackerStructuredData(false);
      const onFaq = sdOn.find((entry) => entry["@type"] === "FAQPage");
      const offFaq = sdOff.find((entry) => entry["@type"] === "FAQPage");
      expect(onFaq?.mainEntity?.find((item) => item.name === "Is there a free way to see who unfollowed me?")).toBeDefined();
      expect(offFaq?.mainEntity?.find((item) => item.name === "Is there a free way to see who unfollowed me?")).toBeUndefined();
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
