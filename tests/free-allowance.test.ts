import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import { SupabaseBillingStore } from "@/lib/billing/store";
import type { BillingPlan } from "@/lib/billing/types";
import { faqItems } from "@/lib/faq";
import { paidPlans } from "@/lib/pricing";
import { homepageStructuredData } from "@/lib/structured-data";

const subjectId = "11111111-1111-4111-8111-111111111111";
const migrationUrl = new URL("../supabase/migrations/006_reduce_free_rows.sql", import.meta.url);

interface Grant {
  plan: BillingPlan;
  rows_total: number;
  provider?: string;
  provider_grant_key?: string;
}

// Injected persistence models the unchanged Free unique constraint / ON CONFLICT
// behavior. The real status calculation is exercised; no database or network is used.
async function mockStore(existing: Grant[] = [], canonicalAlias = false) {
  const sql = await readFile(migrationUrl, "utf8");
  const match = sql.match(/values \(p_subject_id, 'free', (\d+)\) on conflict do nothing/);
  expect(match).not.toBeNull();
  const freeRows = Number(match![1]);
  const grants = existing.map((grant) => ({ ...grant }));
  const subjects = new Set<string>();
  const rpc = vi.fn(async (name: string, input: { p_subject_id: string }) => {
    expect(name).toBe("ensure_billing_subject");
    expect(input.p_subject_id).toBe(subjectId);
    subjects.add(input.p_subject_id);
    if (!canonicalAlias && !grants.some((grant) => grant.plan === "free")) {
      grants.push({ plan: "free", rows_total: freeRows });
    }
    return { data: null, error: null };
  });
  const from = vi.fn((table: string) => {
    const result = { data: table === "entitlement_grants" ? grants : [], error: null };
    return {
      select: () => ({
        eq: () => ({
          ...result,
          in: () => result,
          order: () => ({ limit: () => result }),
        }),
      }),
    };
  });
  return { store: new SupabaseBillingStore({ rpc, from } as never), grants, subjects, rpc };
}

describe("Free 100 future grants", () => {
  it("only changes the automatic grant amount in the latest ensure function", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    const previous = await readFile(new URL("../supabase/migrations/002_billing_customer_identity.sql", import.meta.url), "utf8");
    const priorFunction = previous.slice(
      previous.indexOf("create or replace function public.ensure_billing_subject("),
      previous.indexOf("create or replace function public.find_or_create_billing_customer("),
    ).trim();
    expect(sql).toContain(priorFunction.replace("'free', 500", "'free', 100"));
    expect(sql).not.toMatch(/\b(?:update|delete|truncate|drop|alter)\s+(?:public\.)?(?:entitlement_grants|table)/i);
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

  it("keeps an existing Free 500 grant unchanged", async () => {
    const { store, grants } = await mockStore([{ plan: "free", rows_total: 500 }]);
    await store.ensureBillingSubject(subjectId);
    expect(await store.getStatus(subjectId)).toMatchObject({ plan: "free", totalRows: 500, remainingRows: 500 });
    expect(grants).toEqual([{ plan: "free", rows_total: 500 }]);
  });

  it.each(["starter", "scale", "subscription"] as const)(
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

  it("preserves canonical alias protection against a new Free grant", async () => {
    const { store, grants } = await mockStore([], true);
    await store.ensureBillingSubject(subjectId);
    expect(grants).toHaveLength(0);
  });

  it("keeps paid pricing, monthly quota and repeat rules unchanged", () => {
    expect(paidPlans.starter).toMatchObject({ price: 19, rows: 3_000, billing: "one_time", repeatExports: "standard" });
    expect(paidPlans.scale).toMatchObject({ price: 39, rows: 8_000, billing: "one_time", repeatExports: "standard" });
    expect(paidPlans.subscription).toMatchObject({ price: 29, rows: 8_000, billing: "monthly", repeatExports: "unlimited" });
  });

  it("uses Free 100 in pricing and the shared visible/schema FAQ", async () => {
    const pricing = await readFile(new URL("../components/pricing-section.tsx", import.meta.url), "utf8");
    expect(pricing).toContain("Up to 100 follower rows");
    expect(pricing).toContain("Export up to 100 Instagram follower records");
    expect(pricing).not.toContain("500");
    const faq = faqItems.find((item) => item.question === "Is this IG Follower Export Tool free?");
    expect(faq?.answer).toContain("up to 100 follower rows");
    expect(faq?.answer).not.toContain("500");
    const schema = homepageStructuredData["@graph"].find((item) => item["@type"] === "FAQPage");
    expect(schema?.mainEntity?.find((item) => item.name === faq?.question)?.acceptedAnswer.text).toBe(faq?.answer);
  });
});
