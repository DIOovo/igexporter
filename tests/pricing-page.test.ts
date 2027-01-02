import { headers } from "next/headers";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PricingPage, { metadata } from "@/app/pricing/page";
import { paidPlans, TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { pricingFaqItems, pricingFaqStructuredData } from "@/lib/pricing-faq";
import { isAnnualMembershipEnabled, isBundleCheckoutEnabled } from "@/lib/waffo/config";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/free-export", () => ({ getFreeExportEnabled: vi.fn(async () => true) }));
beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(new Headers());
  vi.mocked(isBundleCheckoutEnabled).mockReturnValue(false);
  vi.mocked(isAnnualMembershipEnabled).mockReturnValue(false);
});

async function renderPricingPage() {
  const stream = await renderToReadableStream(await PricingPage());
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan, unavailable }: { plan: string; unavailable?: boolean }) =>
    createElement("button", { "data-checkout-plan": plan, disabled: unavailable }, plan),
}));

vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false, isBundleCheckoutEnabled: vi.fn(() => false), isAnnualMembershipEnabled: vi.fn(() => false) }));

describe("independent Export and Tracking pricing page", () => {
  it("publishes the requested self-canonical metadata and both product lines", async () => {
    const html = await renderPricingPage();

    expect(metadata.title).toBe("Pricing — Export Packs & Unfollower Tracking");
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(String(metadata.alternates?.canonical)).toContain("/pricing");
    expect(html).toContain(">Pricing<");
    expect(html).toContain(paidPlans.starter.priceLabel);
    expect(html).toContain(paidPlans.scale_pack.priceLabel);
    expect(html).toContain(paidPlans.pro_49.name);
    expect(html).toContain(">Choose Export<");
    expect(html).toContain(">Choose Tracking<");
    for (const key of TRACKING_PAID_PLAN_KEYS) {
      expect(html).toContain(trackingPlans[key].name);
      expect(html).toContain(trackingPlans[key].priceLabel);
      expect(html).toContain(`data-checkout-plan=\"${key}\"`);
    }
    expect(html).not.toContain("Automatically checked every week");
    expect(html).not.toContain("provider credits");
  });

  it("shows one paid membership with both benefits alongside the one-time packs", async () => {
    vi.mocked(isBundleCheckoutEnabled).mockReturnValue(true);
    vi.mocked(isAnnualMembershipEnabled).mockReturnValue(true);
    try {
      const html = await renderPricingPage();
      expect(html).not.toContain(">Choose Export<");
      expect(html).not.toContain(">See Pro Membership<");
      const hero = html.match(/<section[^>]*>[\s\S]*?<\/section>/)?.[0];
      expect(hero).toMatch(/Pro Membership <strong[^>]*>\$500\/year<\/strong> or <span[^>]*>\$49\/month<\/span>/);
      expect(hero).toContain("One-time export packs from $19.");
      expect(html).toContain('id="export-packs"');
      expect(html).toContain('id="export-pack-pro_bundle"');
      expect(html).toMatch(/aria-pressed="true"[^>]*>Annual<\/button>/);
      expect(html).toContain("US$500 billed once a year");
      expect(html).toContain("Save $88 (15%) vs. $588 paid monthly");
      expect(html).toContain("$41.67 per month");
      expect(html).toContain("$1.67 per 1,000 rows at full usage");
      expect(html).toContain('data-checkout-plan="pro_bundle_annual"');
      expect(html).not.toContain('data-checkout-plan="pro_bundle"');
      expect(html).toContain('data-checkout-plan="starter"');
      expect(html).toContain('data-checkout-plan="scale"');
      expect(html).toContain('data-checkout-plan="scale_pack"');
      expect(html).not.toMatch(/data-checkout-plan="(tracking_\w+|pro_49)"/);
      const advancedCard = html.match(/<article id="export-pack-scale"[^>]*>[\s\S]*?<\/article>/)?.[0];
      expect(advancedCard).toContain("Recommended");
      expect(advancedCard).toContain("$4.88");
      expect(html).toContain("$6.33");
      expect(html).toContain("$2.98");
      expect(html).toContain("25,000 rows/month");
      expect(html).toContain("Monitor up to 5,000 followers");
      expect(html).toContain("20 Export Credits");
      expect(html).toContain("What does Pro Membership include?");
    } finally {
      vi.mocked(isBundleCheckoutEnabled).mockReturnValue(false);
    }
  });

  it("shows the monthly price in the hero when annual checkout is unavailable", async () => {
    vi.mocked(isBundleCheckoutEnabled).mockReturnValue(true);
    const html = await renderPricingPage();
    const hero = html.match(/<section[^>]*>[\s\S]*?<\/section>/)?.[0];
    expect(hero).toMatch(/Pro Membership <strong[^>]*>\$49\/month<\/strong>/);
    expect(hero).not.toContain("$500/year");
  });

  it("shows the 12-month validity badge on every one-time Export pack card", async () => {
    const html = await renderPricingPage();
    for (const key of ["starter", "scale", "scale_pack"] as const) {
      const cardPattern = new RegExp(
        `<article[^>]*>[\\s\\S]*?${paidPlans[key].name}[\\s\\S]*?Valid for 12 months from purchase[\\s\\S]*?</article>`,
      );
      expect(html).toMatch(cardPattern);
    }
  });

  it("uses one FAQ source for visible copy and FAQPage JSON-LD", async () => {
    const html = await renderPricingPage();
    expect(pricingFaqStructuredData.mainEntity).toHaveLength(pricingFaqItems.length);
    for (const [index, item] of pricingFaqItems.entries()) {
      expect(html).toContain(item.question.replaceAll("'", "&#x27;"));
      expect(pricingFaqStructuredData.mainEntity[index]).toMatchObject({
        name: item.question,
        acceptedAnswer: { text: item.answer },
      });
    }
  });

  it.each([
    { cloudflare: "br", vercel: "US", language: "pt-BR", methods: "Pix, boleto ou PicPay" },
    { cloudflare: "MX", vercel: "US", language: "es-419", methods: "Mercado Pago" },
    { cloudflare: "CL", vercel: "US", language: "es-419", methods: "Mercado Pago" },
  ])("shows a one-time payment note for $cloudflare / $vercel", async ({ cloudflare, vercel, language, methods }) => {
    const requestHeaders = new Headers({
      "x-vercel-ip-country": vercel,
      "accept-language": "en-US",
    });
    if (cloudflare) requestHeaders.set("cf-ipcountry", cloudflare);
    vi.mocked(headers).mockResolvedValue(requestHeaders);

    const html = await renderPricingPage();
    expect(html).toContain(`lang="${language}"`);
    expect(html).toContain(methods);
  });

  it.each([
    { cloudflare: null, vercel: null, proxied: false },
    { cloudflare: "US", vercel: "BR", proxied: true },
    { cloudflare: "XX", vercel: "BR", proxied: true },
    { cloudflare: "AR", vercel: "BR", proxied: true },
    { cloudflare: "DE", vercel: "BR", proxied: true },
    { cloudflare: "PT", vercel: "BR", proxied: true },
    { cloudflare: null, vercel: "BR", proxied: false },
    { cloudflare: null, vercel: "BR", proxied: true },
  ])("uses default pricing copy for $cloudflare / $vercel (proxied: $proxied)", async ({ cloudflare, vercel, proxied }) => {
    const requestHeaders = new Headers({ "accept-language": "pt-BR" });
    if (cloudflare) requestHeaders.set("cf-ipcountry", cloudflare);
    if (vercel) requestHeaders.set("x-vercel-ip-country", vercel);
    if (proxied) requestHeaders.set("cf-ray", "example-FRA");
    vi.mocked(headers).mockResolvedValue(requestHeaders);

    const html = await renderPricingPage();
    expect(html).not.toContain("lang=\"pt-BR\"");
    expect(html).not.toContain("lang=\"es-419\"");
  });
});
