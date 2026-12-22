import { headers } from "next/headers";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PricingPage, { metadata } from "@/app/pricing/page";
import { paidPlans, TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { pricingFaqItems, pricingFaqStructuredData } from "@/lib/pricing-faq";
import { isBundleCheckoutEnabled } from "@/lib/waffo/config";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/free-export", () => ({ getFreeExportEnabled: vi.fn(async () => true) }));
let renderedPricing: ReactNode;
vi.mock("@/components/pricing-section", () => ({
  PricingSection: ({ oneTimePaymentNote }: { oneTimePaymentNote?: ReactNode }) =>
    createElement("div", null, oneTimePaymentNote, renderedPricing),
}));
beforeEach(async () => {
  vi.mocked(headers).mockResolvedValue(new Headers());
  vi.mocked(isBundleCheckoutEnabled).mockReturnValue(false);
  const original = await vi.importActual<typeof import("@/components/pricing-section")>("@/components/pricing-section");
  renderedPricing = await original.PricingSection({ showAllPlansLink: false });
});

vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan, unavailable }: { plan: string; unavailable?: boolean }) =>
    createElement("button", { "data-checkout-plan": plan, disabled: unavailable }, plan),
}));

vi.mock("@/lib/waffo/config", () => ({ isWaffoProductConfigured: () => false, isBundleCheckoutEnabled: vi.fn(() => false) }));

describe("independent Export and Tracking pricing page", () => {
  it("publishes the requested self-canonical metadata and both product lines", async () => {
    const html = renderToStaticMarkup(await PricingPage());

    expect(metadata.title).toBe("Pricing — Export Packs & Unfollower Tracking");
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(String(metadata.alternates?.canonical)).toContain("/pricing");
    expect(html).toContain(">Pricing<");
    expect(html).toContain(paidPlans.starter.priceLabel);
    expect(html).toContain(paidPlans.scale_pack.priceLabel);
    expect(html).toContain(paidPlans.pro_49.name);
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
    try {
      const original = await vi.importActual<typeof import("@/components/pricing-section")>("@/components/pricing-section");
      renderedPricing = await original.PricingSection({ showAllPlansLink: false, includeFreeTracking: true });
      const html = renderToStaticMarkup(await PricingPage());
      expect(html).toContain('data-checkout-plan="pro_bundle"');
      expect(html).toContain('data-checkout-plan="starter"');
      expect(html).toContain('data-checkout-plan="scale"');
      expect(html).toContain('data-checkout-plan="scale_pack"');
      expect(html).not.toMatch(/data-checkout-plan="(tracking_\w+|pro_49)"/);
      expect(html).toContain("25,000 rows/month");
      expect(html).toContain("Monitor up to 5,000 followers");
      expect(html).toContain("20 Export Credits");
      expect(html).toContain("What does Pro Membership include?");
    } finally {
      vi.mocked(isBundleCheckoutEnabled).mockReturnValue(false);
    }
  });

  it("shows the 12-month validity badge on every one-time Export pack card", async () => {
    const html = renderToStaticMarkup(await PricingPage());
    for (const key of ["starter", "scale", "scale_pack"] as const) {
      const cardPattern = new RegExp(
        `<article[^>]*>[\\s\\S]*?${paidPlans[key].name}[\\s\\S]*?Valid for 12 months from purchase[\\s\\S]*?</article>`,
      );
      expect(html).toMatch(cardPattern);
    }
  });

  it("uses one FAQ source for visible copy and FAQPage JSON-LD", async () => {
    const html = renderToStaticMarkup(await PricingPage());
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

    const html = renderToStaticMarkup(await PricingPage());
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

    const html = renderToStaticMarkup(await PricingPage());
    expect(html).not.toContain("lang=\"pt-BR\"");
    expect(html).not.toContain("lang=\"es-419\"");
  });
});
