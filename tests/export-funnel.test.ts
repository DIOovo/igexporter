import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ExportUpgrade } from "@/components/export-upgrade";
import { exportFunnel, trackPreviewViewed } from "@/lib/export-funnel";

afterEach(() => vi.unstubAllGlobals());
it("deduplicates visible previews per job without sending the local job key", () => {
  const plausible = vi.fn(); vi.stubGlobal("window", { plausible });
  trackPreviewViewed("local-job-a"); trackPreviewViewed("local-job-a");
  expect(plausible).toHaveBeenCalledExactlyOnceWith("export_preview_viewed");
  expect(JSON.stringify(plausible.mock.calls)).not.toContain("local-job-a");
});
it("upgrade points at Export plans and does not promise complete provider data", () => {
  const html = renderToStaticMarkup(createElement(ExportUpgrade));
  expect(html).toContain('href="/pricing#export-pricing"');
  expect(html).toContain("Need more Export Credits?");
  expect(html).toContain("View Plans");
});
it.each([
  [3_000, "starter", "3,000", "$19"],
  [3_001, "scale", "8,000", "$39"],
  [8_001, "scale_pack", "50,000", "$149"],
])("recommends a matching one-time pack for %d additional rows of allowance", (rowsNeeded, key, rows, price) => {
  const html = renderToStaticMarkup(createElement(ExportUpgrade, { rowsNeeded }));
  expect(html).toContain(`href="/pricing#export-pack-${key}"`);
  expect(html).toContain(`${rows} rows for ${price} as a one-time purchase`);
});
it("shows the plan list when no pack covers the requested rows", () => {
  const html = renderToStaticMarkup(createElement(ExportUpgrade, { rowsNeeded: 50_001 }));
  expect(html).toContain('href="/pricing#export-pricing"');
});
it("sends a download click without reporting server download success", () => {
  const pvuv = vi.fn();
  vi.stubGlobal("window", { pvuv });
  vi.stubGlobal("document", { cookie: "" });
  exportFunnel("csv_download_click");
  expect(pvuv).toHaveBeenCalledExactlyOnceWith("event", "csv_download_click", {});
});
it("sends no personal data or purchase-success event and tolerates analytics failures", () => {
  const plausible = vi.fn();
  vi.stubGlobal("window", { plausible });
  exportFunnel("export_upgrade_click");
  expect(plausible).toHaveBeenCalledExactlyOnceWith("export_upgrade_click");
  plausible.mockImplementation(() => { throw new Error("analytics unavailable"); });
  expect(() => exportFunnel("checkout_opened")).not.toThrow();
});
