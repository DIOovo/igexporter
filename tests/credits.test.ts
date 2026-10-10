import { describe, expect, it } from "vitest";

import {
  capacityToTrackingCredits,
  formatCredits,
  rowsToExportCredits,
} from "@/lib/credits";
import { paidPlans, PUBLIC_PAID_PLAN_KEYS, trackingPlans, TRACKING_PAID_PLAN_KEYS } from "@/lib/pricing";

describe("credit conversion helpers", () => {
  it("converts exported rows to Export Credits at 1 Credit per 10 rows", () => {
    expect(rowsToExportCredits(125)).toBe(12.5);
    expect(rowsToExportCredits(500)).toBe(50);
    expect(rowsToExportCredits(3_000)).toBe(300);
    expect(rowsToExportCredits(50_000)).toBe(5_000);
    expect(rowsToExportCredits(1)).toBe(0.1);
    expect(rowsToExportCredits(0)).toBe(0);
  });

  it("converts monitored followers to Tracking Credits at 1 Credit per 10 followers", () => {
    expect(capacityToTrackingCredits(2_000 + 2_500)).toBe(450);
    expect(capacityToTrackingCredits(4_000)).toBe(400);
    expect(capacityToTrackingCredits(10_000)).toBe(1_000);
    expect(capacityToTrackingCredits(0)).toBe(0);
  });

  it("formats Credits with up to one decimal and thousands separators", () => {
    expect(formatCredits(12.5)).toBe("12.5");
    expect(formatCredits(50)).toBe("50");
    expect(formatCredits(5_000)).toBe("5,000");
    expect(formatCredits(0.1)).toBe("0.1");
    expect(formatCredits(0)).toBe("0");
    expect(formatCredits(20.5)).toBe("20.5");
    expect(formatCredits(300.0)).toBe("300");
  });
});

describe("plan card copy stays consistent with the shared numeric source", () => {
  it("states Export Credits equal to rows / 10 in every public paid plan label", () => {
    for (const key of PUBLIC_PAID_PLAN_KEYS) {
      const plan = paidPlans[key];
      expect(plan.allowanceLabel).toContain(`${formatCredits(rowsToExportCredits(plan.rows))} Export Credits`);
      expect(plan.allowanceLabel).toContain(plan.rows.toLocaleString("en-US"));
    }
  });

  it("states Tracking Credits equal to capacity / 10 in every paid tracking label", () => {
    for (const key of TRACKING_PAID_PLAN_KEYS) {
      const plan = trackingPlans[key];
      expect(plan.capacityLabel).toContain(`${formatCredits(capacityToTrackingCredits(plan.capacity))} Tracking Credits`);
      expect(plan.capacityLabel).toContain(plan.capacity.toLocaleString("en-US"));
    }
  });

  it("keeps prices, rows and capacity values unchanged", () => {
    expect(paidPlans.starter).toMatchObject({ price: 19, rows: 3_000 });
    expect(paidPlans.scale).toMatchObject({ price: 39, rows: 8_000 });
    expect(paidPlans.scale_pack).toMatchObject({ price: 149, rows: 50_000 });
    expect(paidPlans.subscription).toMatchObject({ price: 29, rows: 8_000 });
    expect(paidPlans.pro_49).toMatchObject({ price: 49, rows: 25_000 });
    expect(trackingPlans.tracking_weekly).toMatchObject({ price: 4.99, capacity: 4_000 });
    expect(trackingPlans.tracking_pro).toMatchObject({ price: 29, capacity: 5_000 });
    expect(trackingPlans.tracking_plus).toMatchObject({ price: 49, capacity: 10_000 });
    expect(trackingPlans.tracking_yearly).toMatchObject({ price: 290, capacity: 5_000 });
  });
});
