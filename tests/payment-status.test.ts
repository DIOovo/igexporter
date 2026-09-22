import { readFile } from "node:fs/promises";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/billing/status/route";
import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";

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
});
