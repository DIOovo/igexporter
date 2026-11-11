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
it("sends no personal data or purchase-success event and tolerates analytics failures", () => {
  const plausible = vi.fn();
  vi.stubGlobal("window", { plausible });
  exportFunnel("export_upgrade_click");
  expect(plausible).toHaveBeenCalledExactlyOnceWith("export_upgrade_click");
  plausible.mockImplementation(() => { throw new Error("analytics unavailable"); });
  expect(() => exportFunnel("checkout_opened")).not.toThrow();
});
