import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import {
  getExportCreditsPresentation,
  isBillingStatus,
} from "@/lib/export-credits";

describe("Export Credits", () => {
  it("shows the anonymous Free allowance", () => {
    expect(getExportCreditsPresentation({ plan: "free", remainingRows: 500 })).toEqual({
      creditsLabel: "50 Export Credits available",
      rowsLabel: "Free allowance · up to 500 follower rows",
      planLabel: null,
    });
  });

  it("shows fractional Credits after partial usage", () => {
    expect(getExportCreditsPresentation({ plan: "free", remainingRows: 125 }).creditsLabel)
      .toBe("12.5 Export Credits available");
    expect(getExportCreditsPresentation({ plan: "free", remainingRows: 100 }).creditsLabel)
      .toBe("10 Export Credits available");
  });

  it("shows paid remaining Credits with the customer-facing plan name", () => {
    expect(getExportCreditsPresentation({ plan: "starter", remainingRows: 3_000 })).toEqual({
      creditsLabel: "300 Export Credits available",
      rowsLabel: "Up to 3,000 follower rows",
      planLabel: "Starter Plan",
    });
    expect(getExportCreditsPresentation({ plan: "scale", remainingRows: 8_000 }).planLabel)
      .toBe("Advanced Plan");
    expect(getExportCreditsPresentation({ plan: "scale_pack", remainingRows: 50_000 }).creditsLabel)
      .toBe("5,000 Export Credits available");
    expect(getExportCreditsPresentation({ plan: "subscription", remainingRows: 8_000 }).planLabel)
      .toBe("Pro Monthly");
  });

  it("uses a clear exhausted state", () => {
    expect(getExportCreditsPresentation({ plan: "starter", remainingRows: 0 })).toEqual({
      creditsLabel: "No Export Credits remaining",
      rowsLabel: "0 follower rows remaining",
      planLabel: "Starter Plan",
    });
  });

  it("validates the narrow billing status fields used by the client", () => {
    expect(isBillingStatus({ plan: "free", remainingRows: 500 })).toBe(true);
    expect(isBillingStatus({ plan: "starter", remainingRows: 3_000 })).toBe(true);
    expect(isBillingStatus({ plan: "scale_pack", remainingRows: 50_000 })).toBe(true);
    expect(isBillingStatus({ plan: "unknown", remainingRows: 500 })).toBe(false);
    expect(isBillingStatus({ plan: "free", remainingRows: -1 })).toBe(false);
  });

  it("uses only the existing read-only billing endpoint and no browser identity storage", async () => {
    const [credits, exporter] = await Promise.all([
      readFile(new URL("../components/export-credits.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/instagram-exporter.tsx", import.meta.url), "utf8"),
    ]);

    expect(credits).toContain('fetch("/api/billing/status"');
    expect(credits).toContain('cache: "no-store"');
    expect(credits).not.toMatch(/service.role|SUPABASE|localStorage|sessionStorage/i);
    expect(exporter).toMatch(/<ExportCredits\s+refreshKey=\{creditsRefreshKey\}\s+targetRows=\{recommendedTargetRows\}/);
  });
});
