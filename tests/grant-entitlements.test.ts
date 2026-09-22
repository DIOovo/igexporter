import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { oneTimeGrantPeriod, ONE_TIME_EXPIRY_POLICY } from "@/lib/billing/one-time-expiry";

const migrationUrl = new URL("../supabase/migrations/010_grant_level_entitlements.sql", import.meta.url);

describe("one-time grant expiry policy", () => {
  it("expires new Starter and Advanced purchases after twelve calendar months", () => {
    expect(oneTimeGrantPeriod(ONE_TIME_EXPIRY_POLICY, "2026-09-22")).toEqual({
      periodStart: "2026-09-22T00:00:00.000Z",
      periodEnd: "2027-09-22T00:00:00.000Z",
    });
    expect(oneTimeGrantPeriod(ONE_TIME_EXPIRY_POLICY, "2024-02-29")).toEqual({
      periodStart: "2024-02-29T00:00:00.000Z",
      periodEnd: "2025-02-28T00:00:00.000Z",
    });
  });

  it("grandfathers old webhooks without the policy marker", () => {
    expect(oneTimeGrantPeriod(undefined, "2026-09-22")).toBeNull();
    expect(oneTimeGrantPeriod(undefined, undefined)).toBeNull();
  });

  it("rejects a marked checkout without a trusted payment date", () => {
    expect(() => oneTimeGrantPeriod(ONE_TIME_EXPIRY_POLICY, undefined)).toThrow(/payment date/);
    expect(() => oneTimeGrantPeriod(ONE_TIME_EXPIRY_POLICY, "2026-02-30")).toThrow(/invalid/);
    expect(() => oneTimeGrantPeriod("unknown", "2026-09-22")).toThrow(/policy/);
  });
});

describe("grant allocation migration contract", () => {
  it("keeps committed usage scoped to its original grant when that grant expires", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql).toContain("create table public.entitlement_usage_allocations");
    expect(sql).toContain("unique (usage_id, grant_id)");
    expect(sql).toContain("where x.grant_id = g.id");
    expect(sql).toContain("where x.grant_id = e.id");
    expect(sql).toContain("g.billing_period_end > now()");
    expect(sql).not.toMatch(/update public\.entitlement_grants\s+set billing_period_end/i);
  });

  it("serializes reservations and keeps grant selection on the server", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql).toContain("where id = p_subject_id for update");
    expect(sql).toContain("case when g.plan = 'subscription' and g.billing_period_end is not null then 0");
    expect(sql).toContain("g.billing_period_end asc nulls last, g.created_at, g.id");
    expect(sql).toContain("insert into public.entitlement_usage_allocations");
    expect(sql).toContain("v_take := least(v_available, p_requested_rows - v_reserved)");
  });

  it("settles and releases in original allocation order across all usage paths", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql).toContain("after update of status on public.entitlement_usage");
    expect(sql).toContain("where usage_id = new.id order by allocation_order for update");
    expect(sql).toContain("case when new.status = 'committed' then new.rows_consumed else 0 end");
    expect(sql).toContain("rows_consumed = v_take");
  });

  it("attributes refunds to the originating order rather than Pro", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql.match(/a\.source_order_id = (?:g|e)\.source_order_id/g)?.length).toBe(2);
    expect(sql).not.toContain("sum(rows_delta) from public.entitlement_adjustments");
  });

  it("records historical attribution ambiguity and preserves Free usage on identity merge", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql).toContain("entitlement_allocation_backfill_audit");
    expect(sql).toContain("historical usage % cannot be allocated");
    expect(sql).toContain("set grant_id = v_target_free_id");
  });
});
