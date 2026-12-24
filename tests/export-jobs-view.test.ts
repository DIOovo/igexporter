import { describe, expect, it } from "vitest";

import type { ExportControllerState } from "@/lib/export-jobs/controller";
import { toExportView } from "@/lib/export-jobs/view";
import type { PublicExportJob } from "@/lib/export-jobs/types";

const JOB_ID = "00000000-0000-4000-8000-000000000001";

function publicJob(overrides: Partial<PublicExportJob> = {}): PublicExportJob {
  return {
    id: JOB_ID,
    status: "ready",
    reservedRows: 10_000,
    exportedRows: 0,
    diagnostics: { providerRowsReceived: 0, uniqueRowsStored: 0, duplicateRowsDropped: 0, quotaRowsSkipped: 0, pagesFetched: 0, creditsUsed: 0 },
    pagesFetched: 0,
    creditsUsed: 0,
    hasMore: true,
    stopReason: null,
    downloadReady: false,
    activeExpiresAt: "2026-09-12T01:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

function settled(status: PublicExportJob["status"], overrides: Partial<PublicExportJob> = {}): ExportControllerState {
  const downloadable = status === "completed" || status === "partial";
  const job = publicJob({
    status,
    exportedRows: overrides.exportedRows ?? (downloadable ? 100 : 0),
    downloadReady: downloadable,
    ...overrides,
  });
  const canDownload = downloadable && job.downloadReady && job.exportedRows > 0;
  return {
    operation: "settled",
    job,
    canDownload,
    downloadUrl: canDownload ? `/api/instagram/export-jobs/${JOB_ID}/download` : null,
  };
}

describe("toExportView", () => {
  it("maps a completed job to a downloadable settled view", () => {
    const view = toExportView(settled("completed"));

    expect(view).toMatchObject({ kind: "settled", status: "completed", canDownload: true });
    expect(view.headline).toBe("Export complete");
    expect(view.detail).toBe("Your CSV is ready to download.");
    expect(view.downloadUrl).toBe(`/api/instagram/export-jobs/${JOB_ID}/download`);
  });

  it("explains a completed export with no rows instead of promising a CSV", () => {
    const view = toExportView(settled("completed", { exportedRows: 0, downloadReady: false }));

    expect(view).toMatchObject({ canDownload: false, downloadUrl: null, detail: "No follower rows were available to export." });
  });

  it("explains an unavailable CSV for a completed export with rows", () => {
    const view = toExportView(settled("completed", { downloadReady: false }));

    expect(view).toMatchObject({ canDownload: false, downloadUrl: null, detail: "This CSV is no longer available for download." });
  });

  it("maps partial to a downloadable settled view", () => {
    const view = toExportView(settled("partial"));

    expect(view).toMatchObject({ kind: "settled", status: "partial", canDownload: true });
    expect(view.headline).toBe("Export partially completed");
  });

  it("identifies a downloadable result that reached its row allowance", () => {
    const view = toExportView(settled("partial", {
      exportedRows: 200,
      reservedRows: 200,
      stopReason: "allowance_limit",
    }));

    expect(view.headline).toBe("Exported 200 rows");
    expect(view.detail).toBe("You reached the row limit for this export. Your CSV is ready to download.");
    expect(view.canDownload).toBe(true);
  });

  it("does not offer a download for a failed job", () => {
    const view = toExportView(settled("failed", { exportedRows: 0, downloadReady: false }));

    expect(view).toMatchObject({ kind: "settled", status: "failed", canDownload: false });
    expect(view.downloadUrl).toBeNull();
  });

  it("maps canceled to a non-downloadable view", () => {
    const view = toExportView(settled("canceled"));

    expect(view).toMatchObject({ kind: "settled", status: "canceled", canDownload: false });
    expect(view.headline).toBe("Export canceled");
  });

  it("maps expired to a non-downloadable view", () => {
    const view = toExportView(settled("expired"));

    expect(view).toMatchObject({ kind: "settled", status: "expired", canDownload: false });
    expect(view.headline).toBe("Export expired");
  });

  it("exposes a cancellable working view while continuing", () => {
    const state: ExportControllerState = {
      operation: "continuing",
      job: publicJob({ status: "running", exportedRows: 1240, reservedRows: 3000 }),
      canDownload: false,
      downloadUrl: null,
    };

    const view = toExportView(state);

    expect(view).toMatchObject({ kind: "working", canCancel: true });
    expect(view.headline).toBe("Exporting followers");
    expect(view.canDownload).toBe(false);
  });

  it("maps creating to a non-cancellable creating view", () => {
    const state: ExportControllerState = {
      operation: "creating",
      job: null,
      canDownload: false,
      downloadUrl: null,
    };

    const view = toExportView(state);

    expect(view).toMatchObject({ kind: "creating", canCancel: false });
    expect(view.headline).toBe("Creating export");
  });

  it("maps error to a safe message without a download", () => {
    const state: ExportControllerState = {
      operation: "error",
      job: null,
      canDownload: false,
      downloadUrl: null,
      error: { code: "EXPORT_FAILED", message: "The export could not be completed.", retryable: false },
    };

    const view = toExportView(state);

    expect(view).toMatchObject({ kind: "error", canCancel: false });
    expect(view.detail).toBe("The export could not be completed.");
  });

  it("shows a specific headline for an existing active export", () => {
    const message = "An export is already in progress. Please resume or wait for it to finish.";
    const state: ExportControllerState = {
      operation: "error",
      job: null,
      canDownload: false,
      downloadUrl: null,
      error: { code: "ACTIVE_EXPORT_JOB_EXISTS", message, retryable: false },
    };

    const view = toExportView(state);

    expect(view).toMatchObject({
      kind: "error",
      headline: "Export already in progress",
      detail: message,
      canCancel: false,
    });
  });

  it("computes progress from reserved rows without guessing a follower total", () => {
    const state: ExportControllerState = {
      operation: "continuing",
      job: publicJob({ status: "running", reservedRows: 3000, exportedRows: 1240, pagesFetched: 12 }),
      canDownload: false,
      downloadUrl: null,
    };

    const view = toExportView(state);

    expect(view.progress).toMatchObject({ currentRows: 1240, targetRows: 3000 });
    expect(view.progress?.percentage).toBe(41);
  });

  it("caps percentage at 100", () => {
    const state: ExportControllerState = {
      operation: "continuing",
      job: publicJob({ status: "running", reservedRows: 100, exportedRows: 500 }),
      canDownload: false,
      downloadUrl: null,
    };

    const view = toExportView(state);

    expect(view.progress?.percentage).toBe(100);
  });
});
