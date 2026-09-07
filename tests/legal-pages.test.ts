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
    expect(terms).toContain("Paid plans are not operationally ready for payment review");
    expect(privacy).toContain(">Privacy Policy<");
    expect(privacy).toContain('href="/terms"');
    expect(privacy).toContain("The Service is intended for users aged 18 or older.");
    expect(privacy).toContain("Waffo Pancake");
    expect(termsMetadata.title).toBe("Terms of Service | IG Exporter");
    expect(privacyMetadata.title).toBe("Privacy Policy | IG Exporter");
  });

  it("publishes HTTPS sitemap entries for the home and legal pages", () => {
    const entries = sitemap();
    const paths = entries.map((entry) => new URL(entry.url).pathname);

    expect(paths).toEqual(["/", "/terms", "/privacy"]);
    expect(entries.every((entry) => entry.url.startsWith("https://"))).toBe(true);
  });

  it("renders Terms and Privacy links in the shared footer", () => {
    const footer = renderToStaticMarkup(createElement(SiteFooter));

    expect(footer).toContain('href="/terms"');
    expect(footer).toContain('href="/privacy"');
  });
});
