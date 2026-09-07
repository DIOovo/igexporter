import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import PrivacyPage, { metadata as privacyMetadata } from "@/app/privacy/page";
import sitemap from "@/app/sitemap";
import TermsPage, { metadata as termsMetadata } from "@/app/terms/page";
import { SiteFooter } from "@/components/site-footer";

describe("legal pages", () => {
  it("renders both public legal pages with their required headings", () => {
    expect(renderToStaticMarkup(createElement(TermsPage))).toContain(">Terms of Service<");
    expect(renderToStaticMarkup(createElement(PrivacyPage))).toContain(">Privacy Policy<");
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
