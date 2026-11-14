import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PricingSection } from "@/components/pricing-section";
import { getFreeExportEnabled } from "@/lib/free-export";
import { getExportFaqItems } from "@/lib/faq";
import { getHomepageStructuredData } from "@/lib/structured-data";
import { getPricingFaqItems, getPricingFaqStructuredData } from "@/lib/pricing-faq";
import { getFollowingViewerFaqItems, getFollowingViewerStructuredData } from "@/lib/following-viewer/faq";
import { paidPlans, PUBLIC_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { POST } from "@/app/api/instagram/profile/route";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { SupabaseExportJobStore } from "@/lib/export-jobs/store";
import { POST as checkout } from "@/app/api/checkout/route";
import { createWaffoCheckout } from "@/lib/waffo/checkout";

const mocks = vi.hoisted(() => ({ status: vi.fn(), enabled: vi.fn() }));
vi.mock("@/lib/free-export", () => ({ getFreeExportEnabled: mocks.enabled }));
vi.mock("@/lib/billing/store", async (original) => ({
  ...await original<typeof import("@/lib/billing/store")>(),
  getBillingStore: () => ({ ensureBillingSubject: vi.fn(), resolveCanonicalSubject: async (id: string) => id, getStatus: mocks.status,
    createCheckoutReference: async () => "fixture-checkout", attachCheckoutSession: vi.fn() }),
}));
vi.mock("@/lib/waffo/checkout", () => ({ createWaffoCheckout: vi.fn(async () => ({ sessionId: "fixture-session", checkoutUrl: "https://checkout.invalid/test", expiresAt: "2026-12-01T00:00:00Z" })) }));
vi.mock("@/lib/waffo/config", async (original) => ({
  ...await original<typeof import("@/lib/waffo/config")>(), getWaffoRuntimeEnvironment: () => "prod",
}));
vi.mock("@/lib/instagram/profile", () => ({ fetchInstagramProfile: vi.fn(async () => ({ profile: {} })) }));
vi.mock("@/lib/config", async (original) => ({
  ...await original<typeof import("@/lib/config")>(), getServerConfig: () => ({ apiKey: "fixture", maxPages: 100 }),
}));
vi.mock("@/components/pricing-checkout-button", () => ({
  PricingCheckoutButton: ({ plan }: { plan: string }) => createElement("button", null, plan),
}));

beforeEach(() => { vi.clearAllMocks(); mocks.enabled.mockResolvedValue(false); });

describe("Free export presentation and upstream safety", () => {
  it("OFF zero-allowance new subjects can still start paid checkout", async () => {
    mocks.status.mockResolvedValue({ remainingRows: 0, plan: "free" });
    const response = await checkout(new Request("http://localhost/api/checkout", { method: "POST", body: JSON.stringify({ plan: "starter" }) }));
    expect(response.status).toBe(200);
    expect(createWaffoCheckout).toHaveBeenCalledWith("starter", "fixture-checkout", { analyticsMetadata: {} });
    expect(mocks.status).not.toHaveBeenCalled();
  });
  it.each([true, false])("renders consistent Pricing, FAQ and schema for enabled=%s", async (enabled) => {
    vi.mocked(getFreeExportEnabled).mockResolvedValue(enabled);
    const html = renderToStaticMarkup(await PricingSection());
    expect(html.includes("20 Export Credits — Export up to 200 rows")).toBe(enabled);
    expect(html.includes("Try for free")).toBe(enabled);
    for (const key of PUBLIC_PAID_PLAN_KEYS) expect(html).toContain(paidPlans[key].priceLabel);
    const home = getHomepageStructuredData(enabled)["@graph"].find((item) => item["@type"] === "FAQPage");
    expect(home?.mainEntity?.map((item) => item.acceptedAnswer.text)).toEqual(getExportFaqItems(enabled).map((item) => item.answer));
    expect(getPricingFaqStructuredData(enabled).mainEntity.map((item) => item.acceptedAnswer.text)).toEqual(getPricingFaqItems(enabled).map((item) => item.answer));
    const following = getFollowingViewerStructuredData(enabled);
    expect(following.find((item) => item["@type"] === "FAQPage")?.mainEntity?.map((item) => item.acceptedAnswer.text)).toEqual(getFollowingViewerFaqItems(enabled).map((item) => item.answer));
    expect(JSON.stringify(following).includes('"price":"0"')).toBe(enabled);
    if (!enabled) {
      expect(JSON.stringify(home)).not.toContain("20 Export Credits");
      expect(JSON.stringify(following)).not.toContain("Free to start");
    }
    expect(trackingPlans.tracking_free.price).toBe(0);
    expect(trackingPlans.tracking_weekly.capacity).toBe(4000);
  });
  it("OFF anonymous direct profile request cannot spend provider credits with zero allowance", async () => {
    mocks.status.mockResolvedValue({ remainingRows: 0, plan: "free" });
    const response = await POST(new Request("http://localhost/api/instagram/profile", { method: "POST", body: JSON.stringify({ handle: "example", freeExportEnabled: true }) }));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "ALLOWANCE_EXHAUSTED" } });
    expect(fetchInstagramProfile).not.toHaveBeenCalled();
  });
  it.each(["free", "starter", "pro_49"])("OFF existing %s balance can check profiles", async (plan) => {
    mocks.status.mockResolvedValue({ remainingRows: 100, plan });
    const response = await POST(new Request("http://localhost/api/instagram/profile", { method: "POST", body: JSON.stringify({ handle: "example" }) }));
    expect(response.status).toBe(200);
    expect(fetchInstagramProfile).toHaveBeenCalledOnce();
  });
  it("ON keeps the existing profile-first workflow", async () => {
    mocks.enabled.mockResolvedValue(true);
    const response = await POST(new Request("http://localhost/api/instagram/profile", { method: "POST", body: JSON.stringify({ handle: "example" }) }));
    expect(response.status).toBe(200);
    expect(mocks.status).not.toHaveBeenCalled();
  });
  it("database insufficient allowance becomes actionable 403, not generic 500", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "insufficient export allowance" } }));
    const store = new SupabaseExportJobStore({ rpc } as never);
    await expect(store.createJob({ billingSubjectId: "subject", instagramHandle: "example", requestedRows: 100, ipHash: "a".repeat(64) }))
      .rejects.toMatchObject({ code: "ALLOWANCE_EXHAUSTED", status: 403 });
    expect(rpc).toHaveBeenCalledOnce();
  });
});
