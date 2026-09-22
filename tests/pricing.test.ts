import { describe, expect, it } from "vitest";

import { paidPlans } from "@/lib/pricing";

describe("production pricing configuration", () => {
  it("keeps the approved prices and row allowances in one shared source", () => {
    expect(paidPlans.starter).toMatchObject({
      price: 19,
      billing: "one_time",
      rows: 3_000,
      repeatExports: "standard",
    });
    expect(paidPlans.scale).toMatchObject({
      price: 39,
      billing: "one_time",
      rows: 8_000,
      repeatExports: "standard",
    });
    expect(paidPlans.scale_pack).toMatchObject({
      key: "scale_pack",
      name: "Scale",
      price: 149,
      billing: "one_time",
      rows: 50_000,
      repeatExports: "standard",
    });
    expect(paidPlans.subscription).toMatchObject({
      price: 29,
      billing: "monthly",
      rows: 8_000,
      repeatExports: "unlimited",
    });
  });
});
