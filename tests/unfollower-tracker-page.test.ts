import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import {
  getUnfollowerTrackerStructuredData,
  unfollowerTrackerFaqItems,
  unfollowerTrackerMeta,
  unfollowerTrackerStructuredData,
} from "@/lib/unfollower-tracker/faq";

describe("Unfollower Tracker page and schema", () => {
  it("uses the required metadata and a self-referencing canonical", () => {
    expect(unfollowerTrackerMeta.title).toBe("Instagram Unfollower Tracker — See Who Unfollowed You");
    expect(unfollowerTrackerMeta.url).toContain("/unfollower-tracker");
  });

  it("keeps visible FAQ copy and FAQPage JSON-LD on the same source of truth", () => {
    const faqSchema = unfollowerTrackerStructuredData.find((item) => item["@type"] === "FAQPage");
    expect(faqSchema?.mainEntity).toEqual(unfollowerTrackerFaqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })));
  });

  it.each([true, false])("publishes only the current Pro Membership offer when bundled (free Tracking: %s)", (freeTrackingEnabled) => {
    const app = getUnfollowerTrackerStructuredData(freeTrackingEnabled, true).find((entry) => entry["@type"] === "SoftwareApplication");
    expect(app?.offers).toEqual([{
      "@type": "Offer",
      name: "Pro Membership",
      price: "49",
      priceCurrency: "USD",
      description: "$49/month for identity-level follower tracking.",
      url: new URL("/pricing#export-pack-pro_bundle", unfollowerTrackerMeta.url).href,
    }]);
  });

  it("keeps standalone Tracking offers when the bundle is disabled", () => {
    const app = getUnfollowerTrackerStructuredData(true, false).find((entry) => entry["@type"] === "SoftwareApplication");
    expect(app?.offers.map(({ name, price }) => ({ name, price }))).toEqual(
      TRACKING_PAID_PLAN_KEYS.map((key) => ({ name: trackingPlans[key].name, price: String(trackingPlans[key].price) })),
    );
  });

  it("adds navigation, sitemap and bidirectional Follower Tracker links without old coming-soon copy", async () => {
    const [home, follower, sitemap] = await Promise.all([
      readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/follower-tracker/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/sitemap.ts", import.meta.url), "utf8"),
    ]);
    expect(home).toContain('href="/unfollower-tracker"');
    expect(follower).toContain('href="/unfollower-tracker"');
    expect(follower).not.toContain("Unfollower Tracking — Coming Soon");
    expect(sitemap).toContain('/unfollower-tracker');
  });

  it("does not promise automatic, real-time, private or historical-before-baseline tracking", async () => {
    const page = await readFile(new URL("../app/unfollower-tracker/page.tsx", import.meta.url), "utf8");
    expect(page).not.toMatch(/automatic weekly checks|secret tracking|see private followers/i);
    expect(page).toContain("without promising real-time monitoring");
    expect(page).toContain("tracking cannot reach back before it was created");
  });
});
