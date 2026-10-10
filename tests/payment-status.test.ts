import { readFile } from "node:fs/promises";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/billing/status/route";
import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { getPaymentCreditsPresentation } from "@/lib/export-credits";

vi.mock("@/lib/billing/identity", () => ({
  billingCookieHeader: vi.fn(),
  getOrCreateBillingIdentity: vi.fn(),
}));

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...actual, getBillingStore: vi.fn() };
});

const subjectId = "11111111-1111-4111-8111-111111111111";
const aliasSubjectId = "22222222-2222-4222-8222-222222222222";

describe("GET /api/billing/status", () => {
  const getStatus = vi.fn();
  const insertGrant = vi.fn();
  const reserveRows = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getBillingStore).mockReturnValue({
      getStatus,
      insertGrant,
      reserveRows,
    } as unknown as ReturnType<typeof getBillingStore>);
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      cookieSubjectId: subjectId,
      subjectId,
      shouldSetCookie: false,
    });
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    getStatus.mockResolvedValue({
      plan: "starter",
      subscriptionStatus: null,
      remainingRows: 2_750,
      totalRows: 3_500,
      billingPeriodEnd: null,
      paymentConfirmed: true,
      paymentProcessing: false,
    });
  });

  it("returns only the current server-side billing status without granting or consuming rows", async () => {
    const request = new Request("http://localhost/api/billing/status");
    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({
      plan: "starter",
      subscriptionStatus: null,
      remainingRows: 2_750,
      totalRows: 3_500,
      billingPeriodEnd: null,
      paymentConfirmed: true,
      paymentProcessing: false,
    });
    expect(getStatus).toHaveBeenCalledTimes(1);
    expect(getStatus).toHaveBeenCalledWith(subjectId);
    expect(insertGrant).not.toHaveBeenCalled();
    expect(reserveRows).not.toHaveBeenCalled();
  });

  it("returns canonical paid status and refreshes a verified alias cookie", async () => {
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      cookieSubjectId: aliasSubjectId,
      subjectId,
      shouldSetCookie: true,
    });
    vi.mocked(billingCookieHeader).mockReturnValue(
      `igexporter_billing_subject=${subjectId}; HttpOnly`,
    );
    getStatus.mockResolvedValue({
      plan: "subscription",
      subscriptionStatus: "active",
      remainingRows: 6_800,
      totalRows: 8_500,
      billingPeriodEnd: "2026-10-09T00:00:00.000Z",
      paymentConfirmed: true,
      paymentProcessing: false,
    });

    const response = await GET(new Request("http://localhost/api/billing/status"));

    expect(response.status).toBe(200);
    expect(getStatus).toHaveBeenCalledWith(subjectId);
    expect(response.headers.get("set-cookie")).toContain(
      `igexporter_billing_subject=${subjectId}`,
    );
    expect(await response.json()).toMatchObject({
      plan: "subscription",
      remainingRows: 6_800,
    });
  });

  it("returns Scale on the existing billing status contract without a new endpoint", async () => {
    getStatus.mockResolvedValue({
      plan: "scale_pack",
      subscriptionStatus: null,
      remainingRows: 50_000,
      totalRows: 50_500,
      billingPeriodEnd: null,
      paymentConfirmed: true,
      paymentProcessing: false,
    });
    const response = await GET(new Request("http://localhost/api/billing/status"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      plan: "scale_pack",
      remainingRows: 50_000,
      totalRows: 50_500,
    });
    expect(getStatus).toHaveBeenCalledWith(subjectId);
  });

  it("returns a scheduled cancellation with its unchanged billing period end", async () => {
    getStatus.mockResolvedValue({
      plan: "subscription",
      subscriptionStatus: "canceling",
      remainingRows: 7_250,
      totalRows: 8_100,
      billingPeriodEnd: "2026-10-09T00:00:00.000Z",
      paymentConfirmed: true,
      paymentProcessing: false,
    });

    const response = await GET(new Request("http://localhost/api/billing/status"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      plan: "subscription",
      subscriptionStatus: "canceling",
      billingPeriodEnd: "2026-10-09T00:00:00.000Z",
      remainingRows: 7_250,
    });
  });
});

describe("payment success page safety", () => {
  it("polls a read-only status endpoint finitely and contains no entitlement mutation path", async () => {
    const [page, component] = await Promise.all([
      readFile(new URL("../app/payment/success/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/payment-status.tsx", import.meta.url), "utf8"),
    ]);

    expect(page).toContain("<PaymentStatus />");
    expect(component).toMatch(/fetch\("\/api\/billing\/status", \{ cache: "no-store" \}\)/);
    expect(component).toMatch(/const MAX_POLLS = \d+/);
    expect(component).toMatch(/attempts < MAX_POLLS/);
    expect(`${page}\n${component}`).not.toMatch(/localStorage|sessionStorage/);
    expect(`${page}\n${component}`).not.toMatch(/insertGrant|fulfillVerifiedWaffoEvent|markCheckoutStatus/);
    expect(component).not.toMatch(/method:\s*["']POST["']/);
  });

  it("renders Export Credits as the primary confirmed-payment display", async () => {
    const component = await readFile(
      new URL("../components/payment-status.tsx", import.meta.url),
      "utf8",
    );

    expect(component).toContain('import { getPaymentCreditsPresentation } from "@/lib/export-credits";');
    expect(component).toContain("{presentation.heading}");
    expect(component).toContain("{presentation.creditsLabel}");
    expect(component).toContain("{presentation.rowsLabel}");
    expect(component).not.toContain("follower rows remaining on your");
    expect(component).not.toMatch(/\{status\.plan\}/);
  });
});

describe("confirmed payment Export Credits presentation", () => {
  it("shows 275 Export Credits for 2,750 remaining rows with the customer-facing plan name", () => {
    expect(getPaymentCreditsPresentation({ plan: "starter", remainingRows: 2_750 })).toEqual({
      heading: "Export Credits available",
      creditsLabel: "275 Export Credits available",
      rowsLabel: "Equivalent to 2,750 exportable rows",
      planLabel: "Starter Plan",
    });
  });

  it("keeps one-decimal precision for partial credit balances", () => {
    expect(getPaymentCreditsPresentation({ plan: "free", remainingRows: 125 }).creditsLabel)
      .toBe("12.5 Export Credits available");
  });

  it("shows a zero balance as 0 Export Credits", () => {
    expect(getPaymentCreditsPresentation({ plan: "starter", remainingRows: 0 })).toEqual({
      heading: "Export Credits available",
      creditsLabel: "0 Export Credits available",
      rowsLabel: "Equivalent to 0 exportable rows",
      planLabel: "Starter Plan",
    });
  });

  it("maps the Scale plan to its customer-facing label without leaking internal keys", () => {
    const presentation = getPaymentCreditsPresentation({ plan: "scale_pack", remainingRows: 50_000 });
    expect(presentation.planLabel).toBe("Scale");
    expect(JSON.stringify(presentation)).not.toContain("scale_pack");
    expect(presentation.creditsLabel).toBe("5,000 Export Credits available");
  });
});
