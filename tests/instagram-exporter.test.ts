import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const SOURCE = await readFile(
  new URL("../components/instagram-exporter.tsx", import.meta.url),
  "utf8",
);

describe("InstagramExporter resumable wiring", () => {
  it("keeps the profile check flow with the legacy profile endpoint", () => {
    expect(SOURCE).toContain("handleProfileSubmit");
    expect(SOURCE).toContain('fetch("/api/instagram/profile"');
    expect(SOURCE).toContain("TurnstileWidget");
  });

  it("drives export through the controller instead of the legacy sync endpoint", () => {
    expect(SOURCE).toContain("useExportController()");
    expect(SOURCE).toContain("start({");
    expect(SOURCE).toContain("toExportView(");

    expect(SOURCE).not.toMatch(/fetch\("\/api\/instagram\/export"\)/);
  });

  it("only ever sends the Turnstile token on the create job payload", () => {
    expect(SOURCE).toContain("start({ handle: profileResponse.profile.handle, turnstileToken: token })");
  });

  it("derives download, progress, and cancel from the controller state", () => {
    expect(SOURCE).toContain("view.canCancel");
    expect(SOURCE).toContain("view.canDownload");
    expect(SOURCE).toContain("view.downloadUrl");
    expect(SOURCE).toContain("view.progress");
    expect(SOURCE).toContain("handleCancel");
    expect(SOURCE).toContain("void cancel()");
  });

  it("puts the tracked download ahead of the preview", () => {
    const download = SOURCE.indexOf('exportFunnel("csv_download_click")');
    const preview = SOURCE.indexOf("<ExportPreview key=");
    expect(download).toBeGreaterThan(-1);
    expect(preview).toBeGreaterThan(download);
    expect(SOURCE).toContain("Download {numberFormatter.format(exportedRows)}");
  });

  it("guards against double start and repeated clicks", () => {
    expect(SOURCE).toContain("disabled={isExportActive || !turnstileToken}");
  });

  it("persists only a browser-safe job id for refresh recovery", () => {
    expect(SOURCE).toContain("forgetActiveJob");
  });

  it("shows the low-emphasis data availability explanation near the export tool", () => {
    expect(SOURCE).toContain("Data availability:");
    expect(SOURCE).toContain("Instagram may limit follower-list visibility for some profiles");
  });

  it("never references cursor, billing, lease, or SocialCrawl internals", () => {
    expect(SOURCE).not.toMatch(/nextCursor|billing_subject|billingSubjectId|usageId|leaseToken|socialcrawl/i);
  });

  it("no longer constructs the legacy blob CSV result", () => {
    expect(SOURCE).not.toMatch(/exportResult|createObjectURL|getFilename|x-export-/i);
  });

  it("uses fetch only for profile and Turnstile configuration", () => {
    const fetchCalls = SOURCE.match(/fetch\(/g) ?? [];
    expect(fetchCalls.length).toBe(2);
  });
});
