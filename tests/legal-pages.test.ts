import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import PrivacyPage, { metadata as privacyMetadata } from "@/app/privacy/page";
import sitemap from "@/app/sitemap";
import TermsPage, { metadata as termsMetadata } from "@/app/terms/page";
import { SiteFooter } from "@/components/site-footer";

describe("legal pages", () => {
  it("renders both public legal pages with their required headings", () => {
    const terms = renderToStaticMarkup(createElement(TermsPage));
    const privacy = renderToStaticMarkup(createElement(PrivacyPage));

    expect(terms).toContain(">Terms of Service<");
    expect(terms).toContain('href="/privacy"');
    expect(terms).toContain("automatically renews");
    expect(terms).toContain("Waffo Pancake");
    expect(terms).toContain("Refund Policy");
    expect(terms).toContain("7 calendar days");
    expect(terms).toContain("Subscription Cancellation");
    expect(terms).toContain("support@igfollowerexporter.com");
    expect(terms).toContain("https://pancake.waffo.ai/consumer/portal/login");
    expect(terms).not.toContain("not yet been published");
    expect(terms).not.toContain("does not currently publish a dedicated support");
    expect(terms).not.toContain("Payment-review status");
    expect(privacy).toContain(">Privacy Policy<");
    expect(privacy).toContain('href="/terms"');
    expect(privacy).toContain("The Service is intended for users aged 18 or older.");
    expect(privacy).toContain("Waffo Pancake");
    expect(privacy).toContain("support@igfollowerexporter.com");
    expect(termsMetadata.title).toBe("Terms of Service | IG Exporter");
    expect(privacyMetadata.title).toBe("Privacy Policy | IG Exporter");
  });

  it("publishes HTTPS sitemap entries for the existing pages and blog guides", () => {
    const entries = sitemap();
    const paths = entries.map((entry) => new URL(entry.url).pathname);

    expect(paths).toEqual([
      "/", "/pricing", "/follower-tracker", "/unfollower-tracker", "/following-viewer", "/follower-viewer", "/terms", "/privacy",
      "/blog",
      "/blog/how-to-see-who-someone-recently-followed-on-instagram",
      "/blog/instagram-following-list-order",
      "/blog/how-to-see-who-someone-follows-on-instagram",
      "/blog/how-to-see-someones-followers-on-instagram",
    ]);
    expect(entries.every((entry) => entry.url.startsWith("https://"))).toBe(true);
  });

  it("renders legal, support, and billing links in the shared footer", () => {
    const footer = renderToStaticMarkup(createElement(SiteFooter));

    expect(footer).toContain('href="/terms"');
    expect(footer).toContain('href="/privacy"');
    expect(footer).toContain('href="/pricing"');
    expect(footer).toContain('href="mailto:support@igfollowerexporter.com"');
    expect(footer).toContain('href="https://pancake.waffo.ai/consumer/portal/login"');
    expect(footer).toContain('target="_blank"');
    expect(footer).toContain('rel="noopener noreferrer"');
  });
});
