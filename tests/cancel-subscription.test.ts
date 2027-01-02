import { readFile } from "node:fs/promises";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/billing/cancel-subscription/route";
import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import {
  AmbiguousSubscriptionError,
  getBillingStore,
  NoActiveSubscriptionError,
  SupabaseBillingStore,
} from "@/lib/billing/store";
import { cancelWaffoSubscription } from "@/lib/waffo/cancel-subscription";

vi.mock("@/lib/billing/identity", () => ({
  billingCookieHeader: vi.fn(),
  getOrCreateBillingIdentity: vi.fn(),
}));

const billingStore = {
  ensureBillingSubject: vi.fn(),
  resolveCanonicalSubject: vi.fn(),
  findCancellableWaffoSubscription: vi.fn(),
  syncSubscription: vi.fn(),
  syncBundleSubscription: vi.fn(),
};

vi.mock("@/lib/billing/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/billing/store")>();
  return { ...original, getBillingStore: vi.fn(() => billingStore) };
});

vi.mock("@/lib/waffo/cancel-subscription", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/waffo/cancel-subscription")>();
  return { ...original, cancelWaffoSubscription: vi.fn() };
});

const canonicalSubjectId = "11111111-1111-4111-8111-111111111111";
const providerSubscriptionId = "ORD_internal_subscription";
const currentPeriodEnd = "2026-10-09T00:00:00.000Z";

function request(body?: unknown): Request {
  return new Request("http://localhost/api/billing/cancel-subscription", {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("POST /api/billing/cancel-subscription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(getOrCreateBillingIdentity).mockResolvedValue({
      cookieSubjectId: canonicalSubjectId,
      subjectId: canonicalSubjectId,
      shouldSetCookie: false,
    });
    vi.mocked(billingCookieHeader).mockReturnValue(undefined);
    billingStore.findCancellableWaffoSubscription.mockResolvedValue({
      providerSubscriptionId,
      productKey: "subscription",
      status: "active",
      currentPeriodEnd,
    });
    vi.mocked(cancelWaffoSubscription).mockResolvedValue({ status: "canceling" });
    billingStore.syncSubscription.mockResolvedValue(undefined);
  });

  it("uses the canonical subject and server-selected provider subscription ID", async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(getBillingStore).toHaveBeenCalledTimes(1);
    expect(billingStore.findCancellableWaffoSubscription).toHaveBeenCalledWith(canonicalSubjectId);
    expect(cancelWaffoSubscription).toHaveBeenCalledWith(providerSubscriptionId);
    expect(billingStore.syncSubscription).toHaveBeenCalledWith({
      providerSubscriptionId,
      subjectId: canonicalSubjectId,
      productKey: "subscription",
      status: "canceling",
      periodStart: null,
      periodEnd: currentPeriodEnd,
    });
    expect(await response.json()).toEqual({
      ok: true,
      subscriptionStatus: "canceling",
      billingPeriodEnd: currentPeriodEnd,
    });
  });

  it("schedules cancellation on the single combined membership and updates both balances", async () => {
    billingStore.findCancellableWaffoSubscription.mockResolvedValueOnce({
      providerSubscriptionId,
      productKey: "pro_bundle",
      status: "active",
      currentPeriodEnd,
    });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(cancelWaffoSubscription).toHaveBeenCalledExactlyOnceWith(providerSubscriptionId);
    expect(billingStore.syncBundleSubscription).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      providerSubscriptionId,
      subjectId: canonicalSubjectId,
      status: "canceling",
      grantExport: false,
    }));
    expect(billingStore.syncSubscription).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ ok: true, subscriptionStatus: "canceling", billingPeriodEnd: currentPeriodEnd });
  });

  it("rejects every client-supplied order or identity field before billing lookup", async () => {
    for (const body of [
      { orderId: "ORD_attacker" },
      { provider_subscription_id: "ORD_attacker" },
      { billing_subject_id: "another-subject" },
      { email: "attacker@example.com" },
    ]) {
      const response = await POST(request(body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "INVALID_REQUEST" } });
    }

    expect(getOrCreateBillingIdentity).not.toHaveBeenCalled();
    expect(cancelWaffoSubscription).not.toHaveBeenCalled();
  });

  it("does not call Waffo when there is no active subscription", async () => {
    billingStore.findCancellableWaffoSubscription.mockRejectedValueOnce(
      new NoActiveSubscriptionError(),
    );

    const response = await POST(request({}));

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "NO_ACTIVE_SUBSCRIPTION" } });
    expect(cancelWaffoSubscription).not.toHaveBeenCalled();
  });

  it("fails closed and does not call Waffo for ambiguous active subscriptions", async () => {
    billingStore.findCancellableWaffoSubscription.mockRejectedValueOnce(
      new AmbiguousSubscriptionError(),
    );

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: "AMBIGUOUS_SUBSCRIPTION" } });
    expect(cancelWaffoSubscription).not.toHaveBeenCalled();
  });

  it.each(["canceling", "canceled"] as const)(
    "accepts Waffo's %s state and synchronizes it without touching entitlements",
    async (status) => {
      vi.mocked(cancelWaffoSubscription).mockResolvedValueOnce({ status });

      const response = await POST(request());

      expect(response.status).toBe(200);
      expect(billingStore.syncSubscription).toHaveBeenCalledWith(
        expect.objectContaining({ status }),
      );
      expect(JSON.stringify(await response.json())).not.toContain(providerSubscriptionId);
      expect(billingStore.syncBundleSubscription).not.toHaveBeenCalled();
    },
  );

  it("returns a safe error when Waffo fails", async () => {
    vi.mocked(cancelWaffoSubscription).mockRejectedValueOnce(
      new Error("sensitive upstream detail"),
    );

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: { code: "SUBSCRIPTION_CANCELLATION_FAILED" },
    });
    expect(billingStore.syncSubscription).not.toHaveBeenCalled();
  });

  it("does not retry cancellation once the store no longer finds an active row", async () => {
    const first = await POST(request());
    expect(first.status).toBe(200);

    billingStore.findCancellableWaffoSubscription.mockRejectedValueOnce(
      new NoActiveSubscriptionError(),
    );
    const second = await POST(request());

    expect(second.status).toBe(404);
    expect(cancelWaffoSubscription).toHaveBeenCalledTimes(1);
  });
});

describe("cancellable subscription store query", () => {
  function storeWithRows(rows: Array<Record<string, unknown>>) {
    const filters: Array<[string, unknown]> = [];
    const query = {
      data: rows,
      error: null,
      select: vi.fn(() => query),
      eq: vi.fn((field: string, value: unknown) => {
        filters.push([field, value]);
        return query;
      }),
      in: vi.fn((field: string, value: unknown) => {
        filters.push([field, value]);
        return query;
      }),
      limit: vi.fn(() => Promise.resolve({ data: rows, error: null })),
    };
    const admin = { from: vi.fn(() => query) };
    return {
      store: new SupabaseBillingStore(admin as never),
      admin,
      filters,
      query,
    };
  }

  it("locks the lookup to the current canonical subject and active Waffo Pro Monthly rows", async () => {
    const fixture = storeWithRows([{
      provider_subscription_id: providerSubscriptionId,
      product_key: "subscription",
      status: "active",
      current_period_end: currentPeriodEnd,
    }]);

    await expect(fixture.store.findCancellableWaffoSubscription(canonicalSubjectId))
      .resolves.toEqual({
        providerSubscriptionId,
        productKey: "subscription",
        status: "active",
        currentPeriodEnd,
        currentPeriodStart: null,
      });
    expect(fixture.admin.from).toHaveBeenCalledWith("subscriptions");
    expect(fixture.filters).toEqual([
      ["billing_subject_id", canonicalSubjectId],
      ["provider", "waffo"],
      ["product_key", ["subscription", "pro_49", "pro_bundle", "pro_bundle_annual"]],
      ["status", "active"],
    ]);
    expect(fixture.query.limit).toHaveBeenCalledWith(2);
  });

  it("rejects zero or multiple matching rows instead of selecting one", async () => {
    await expect(storeWithRows([]).store.findCancellableWaffoSubscription(canonicalSubjectId))
      .rejects.toBeInstanceOf(NoActiveSubscriptionError);
    await expect(storeWithRows([
      { provider_subscription_id: "ORD_1", status: "active", current_period_end: null },
      { provider_subscription_id: "ORD_2", status: "active", current_period_end: null },
    ]).store.findCancellableWaffoSubscription(canonicalSubjectId))
      .rejects.toBeInstanceOf(AmbiguousSubscriptionError);
  });

  it("reports the active membership after the subscriber leaves a legacy Export plan", async () => {
    const result = (data: unknown) => ({ data, error: null });
    const tableData: Record<string, unknown> = {
      entitlement_grants: [{ plan: "pro_49", rows_total: 25_000 }],
      subscriptions: [
        { product_key: "subscription", status: "canceled" },
        { product_key: "pro_bundle", status: "active", current_period_end: currentPeriodEnd },
      ],
      checkout_references: [],
    };
    const store = new SupabaseBillingStore({
      rpc: vi.fn((name: string) => Promise.resolve(result(
        name === "billing_row_balance" ? [{ total_rows: 25_000, remaining_rows: 25_000 }] : null,
      ))),
      from: vi.fn((table: string) => {
        const query = {
          ...result(tableData[table]),
          select: () => query, in: () => query, eq: () => query, order: () => query,
        };
        return query;
      }),
    } as never);

    await expect(store.getStatus(canonicalSubjectId)).resolves.toMatchObject({
      plan: "pro_bundle",
      subscriptionProductKey: "pro_bundle",
      subscriptionStatus: "active",
      billingPeriodEnd: currentPeriodEnd,
    });
  });

  it("selects only a unique active Legacy subscription for an upgrade", async () => {
    const legacy = storeWithRows([{
      provider_subscription_id: providerSubscriptionId,
      product_key: "subscription",
      status: "active",
      current_period_start: "2026-09-01T00:00:00.000Z",
      current_period_end: currentPeriodEnd,
    }]);
    await expect(legacy.store.findActiveLegacyWaffoSubscription(canonicalSubjectId))
      .resolves.toMatchObject({ providerSubscriptionId, productKey: "subscription" });

    const newPro = storeWithRows([{
      provider_subscription_id: providerSubscriptionId,
      product_key: "pro_49",
      status: "active",
      current_period_end: currentPeriodEnd,
    }]);
    await expect(newPro.store.findActiveLegacyWaffoSubscription(canonicalSubjectId))
      .rejects.toBeInstanceOf(NoActiveSubscriptionError);
  });
});

describe("subscription management UI", () => {
  it("shows the required scheduled-cancellation and confirmation copy without accepting an order ID", async () => {
    const source = await readFile(
      new URL("../components/subscription-management.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain("Cancel your Pro subscription?");
    expect(source).toContain("Keep Pro");
    expect(source).toContain("Cancellation scheduled");
    expect(source).toContain("You will not be charged again after this billing period.");
    expect(source).toContain('fetch("/api/billing/cancel-subscription"');
    expect(source).toContain('body: JSON.stringify({})');
    expect(source).not.toMatch(/providerSubscriptionId|provider_subscription_id|orderId/);
  });
});
