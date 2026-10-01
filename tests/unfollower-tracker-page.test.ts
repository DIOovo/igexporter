import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import {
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
