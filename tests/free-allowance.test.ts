import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import { SupabaseBillingStore } from "@/lib/billing/store";
import type { BillingPlan } from "@/lib/billing/types";
import { faqItems } from "@/lib/faq";
import { paidPlans, PUBLIC_PAID_PLAN_KEYS } from "@/lib/pricing";
import { homepageStructuredData } from "@/lib/structured-data";

const subjectId = "11111111-1111-4111-8111-111111111111";
const migrationUrl = new URL("../supabase/migrations/017_reduce_free_rows_to_100.sql", import.meta.url);

interface Grant {
  plan: BillingPlan;
  rows_total: number;
  provider?: string;
  provider_grant_key?: string;
}

interface SubscriptionRow {
  product_key: "subscription" | "pro_49";
  status: "active" | "canceling" | "canceled" | "past_due";
  current_period_end: string | null;
  updated_at: string;
}

// Injected persistence models the unchanged Free unique constraint / ON CONFLICT
// behavior for new subjects. Preservation of existing grants is tested in PostgreSQL.
async function mockStore(
  existing: Grant[] = [],
  canonicalAlias = false,
  subscriptions: SubscriptionRow[] = [],
) {
  const sql = await readFile(migrationUrl, "utf8");
  const match = sql.match(/values \(p_subject_id, 'free', (\d+)\) on conflict do nothing/);
  expect(match).not.toBeNull();
  const freeRows = Number(match![1]);
  const grants = existing.map((grant) => ({ ...grant }));
  const subjects = new Set<string>();
  const rpc = vi.fn(async (name: string, input: { p_subject_id: string }) => {
    expect(input.p_subject_id).toBe(subjectId);
    if (name === "billing_row_balance") {
      const total = grants.reduce((sum, grant) => sum + grant.rows_total, 0);
      return { data: [{ total_rows: total, remaining_rows: total }], error: null };
    }
    expect(name).toBe("ensure_billing_subject");
    subjects.add(input.p_subject_id);
    if (!canonicalAlias && !grants.some((grant) => grant.plan === "free")) {
      grants.push({ plan: "free", rows_total: freeRows });
    }
    return { data: null, error: null };
  });
  const from = vi.fn((table: string) => {
    const result = {
      data: table === "entitlement_grants" ? grants : table === "subscriptions" ? subscriptions : [],
      error: null,
    };
    const query = {
      ...result,
      eq: () => query,
      in: () => query,
      order: () => query,
      limit: () => result,
    };
    return {
      select: () => query,
    };
  });
  return { store: new SupabaseBillingStore({ rpc, from } as never), grants, subjects, rpc };
}

describe("Free 100 lifetime grants", () => {
  it("creates future Free 100 grants and never modifies or re-heals existing grants", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql).toContain("values (p_subject_id, 'free', 100) on conflict do nothing");
    expect(sql).not.toMatch(/update\s+public\.entitlement_grants/i);
    expect(sql).not.toContain("free_allowance_upgrade_audit");
    expect(sql).not.toContain("set rows_total = 500");
    expect(sql).not.toMatch(/\b(?:delete|truncate|drop)\s+(?:public\.)?(?:entitlement_grants|entitlement_usage)/i);
    expect(sql).toContain("on conflict do nothing");
    expect(sql).toContain("from anon, authenticated");
    expect(sql).toContain("to service_role");
  });

  it("gives a new billing subject 100 Free rows", async () => {
    const { store, subjects, grants } = await mockStore();
    expect(await store.getStatus(subjectId)).toMatchObject({ plan: "free", totalRows: 100, remainingRows: 100 });
    expect(subjects.size).toBe(1);
    expect(grants).toEqual([{ plan: "free", rows_total: 100 }]);
  });

  it("repeated ensure calls do not grant another 100 rows", async () => {
    const { store, grants } = await mockStore();
    await store.ensureBillingSubject(subjectId);
    await store.ensureBillingSubject(subjectId);
    expect((await store.getStatus(subjectId)).totalRows).toBe(100);
    expect(grants).toHaveLength(1);
  });

  it("keeps an existing legacy Free 500 grant unchanged", async () => {
    const { store, grants } = await mockStore([{ plan: "free", rows_total: 500 }]);
    await store.ensureBillingSubject(subjectId);
    expect(await store.getStatus(subjectId)).toMatchObject({ plan: "free", totalRows: 500, remainingRows: 500 });
    expect(grants).toEqual([{ plan: "free", rows_total: 500 }]);
  });

  it.each(["starter", "scale", "scale_pack", "subscription", "pro_49"] as const)(
    "preserves additive Free 100 plus %s entitlement",
    async (plan) => {
      const paidRows = paidPlans[plan].rows;
      const { store, grants } = await mockStore();
      await store.ensureBillingSubject(subjectId);
      grants.push({ plan, rows_total: paidRows });
      expect(await store.getStatus(subjectId)).toMatchObject({ plan, totalRows: 100 + paidRows, remainingRows: 100 + paidRows });
      expect(grants.find((grant) => grant.plan === plan)?.rows_total).toBe(paidRows);
    },
  );

  it("does not change support compensation of 500 rows", async () => {
    const supportGrant = { plan: "starter" as const, rows_total: 500, provider: "support", provider_grant_key: "support:ORDER_ID:500" };
    const { store, grants } = await mockStore([supportGrant]);
    await store.ensureBillingSubject(subjectId);
    expect((await store.getStatus(subjectId)).totalRows).toBe(600);
    expect(grants[0]).toEqual(supportGrant);
  });

  it("distinguishes support Pro from real Legacy and new Waffo subscriptions", async () => {
    const support = await mockStore([{ plan: "subscription", rows_total: 8_000 }]);
    expect(await support.store.getStatus(subjectId)).toMatchObject({
      plan: "subscription",
      subscriptionStatus: null,
      subscriptionProductKey: null,
    });

    for (const productKey of ["subscription", "pro_49"] as const) {
      const live = await mockStore(
        [{ plan: productKey, rows_total: paidPlans[productKey].rows }],
        false,
        [{
          product_key: productKey,
          status: "active",
          current_period_end: "2099-10-01T00:00:00.000Z",
          updated_at: "2026-09-23T00:00:00.000Z",
        }],
      );
      expect(await live.store.getStatus(subjectId)).toMatchObject({
        plan: productKey,
        subscriptionStatus: "active",
        subscriptionProductKey: productKey,
      });
    }
  });

  it("preserves canonical alias protection against a new Free grant", async () => {
    const { store, grants } = await mockStore([], true);
    await store.ensureBillingSubject(subjectId);
    expect(grants).toHaveLength(0);
  });

  it("keeps paid pricing, monthly quota and repeat rules unchanged", () => {
    expect(paidPlans.starter).toMatchObject({ price: 19, rows: 3_000, billing: "one_time" });
    expect(paidPlans.scale).toMatchObject({ price: 39, rows: 8_000, billing: "one_time" });
    expect(paidPlans.subscription).toMatchObject({ price: 29, rows: 8_000, billing: "monthly" });
    expect(paidPlans.pro_49).toMatchObject({ price: 49, rows: 25_000, billing: "monthly" });
    expect(PUBLIC_PAID_PLAN_KEYS).toEqual(["starter", "scale", "scale_pack", "pro_49"]);
    expect(PUBLIC_PAID_PLAN_KEYS).not.toContain("subscription");
  });

  it("uses Free 100 in pricing and the shared visible/schema FAQ", async () => {
    const pricing = await readFile(new URL("../components/pricing-section.tsx", import.meta.url), "utf8");
    expect(pricing).toContain("10 Export Credits — Export up to 100 rows");
    expect(pricing).toContain("Start with 10 free Export Credits (100 follower or following rows)");
    const faq = faqItems.find((item) => item.question === "Is this IG Follower Export Tool free?");
    expect(faq?.answer).toContain("10 Export Credits (up to 100 follower rows)");
    const schema = homepageStructuredData["@graph"].find((item) => item["@type"] === "FAQPage");
    expect(schema?.mainEntity?.find((item) => item.name === faq?.question)?.acceptedAnswer.text).toBe(faq?.answer);
  });
});
