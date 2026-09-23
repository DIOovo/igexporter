import { describe, expect, it } from "vitest";

import {
  EXPORT_JOB_DOWNLOAD_HOURS,
  EXPORT_JOB_DOWNLOAD_TTL_SECONDS,
} from "@/lib/export-jobs/constants";
import { paidPlans } from "@/lib/pricing";

describe("production pricing configuration", () => {
  it("keeps the approved prices and row allowances in one shared source", () => {
    expect(paidPlans.starter).toMatchObject({
      price: 19,
      billing: "one_time",
      rows: 3_000,
    });
    expect(paidPlans.scale).toMatchObject({
      price: 39,
      billing: "one_time",
      rows: 8_000,
    });
    expect(paidPlans.scale_pack).toMatchObject({
      key: "scale_pack",
      name: "Scale",
      price: 149,
      billing: "one_time",
      rows: 50_000,
    });
    expect(paidPlans.subscription).toMatchObject({
      price: 29,
      billing: "monthly",
      rows: 8_000,
    });
    expect(paidPlans.pro_49).toMatchObject({
      price: 49,
      billing: "monthly",
      rows: 25_000,
    });
    expect(EXPORT_JOB_DOWNLOAD_HOURS).toBe(24);
    expect(EXPORT_JOB_DOWNLOAD_TTL_SECONDS).toBe(86_400);
  });
});
