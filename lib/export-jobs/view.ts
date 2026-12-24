import type { ExportControllerState } from "@/lib/export-jobs/controller";
import { getExportProgress, type ExportProgress } from "@/lib/export-jobs/progress";
import type { PublicExportJob } from "@/lib/export-jobs/types";

export type ExportViewKind = "idle" | "creating" | "working" | "settled" | "error";

export interface ExportView {
  kind: ExportViewKind;
  status: PublicExportJob["status"] | null;
  progress: ExportProgress | null;
  canCancel: boolean;
  canDownload: boolean;
  downloadUrl: string | null;
  headline: string | null;
  detail: string | null;
}

function settledView(state: Extract<ExportControllerState, { operation: "settled" }>): ExportView {
  const status = state.job?.status ?? null;
  const progress = state.job ? getExportProgress(state.job) : null;

  let headline: string;
  let detail: string;

  switch (status) {
    case "completed":
      headline = "Export complete";
      if (state.canDownload) {
        detail = "Your CSV is ready to download.";
      } else if (progress?.currentRows === 0) {
        detail = "No follower rows were available to export.";
      } else {
        detail = "This CSV is no longer available for download.";
      }
      break;
    case "partial":
      if (state.job?.stopReason === "allowance_limit" && state.canDownload && progress) {
        const rows = progress.currentRows;
        headline = `Exported ${rows.toLocaleString("en-US")} ${rows === 1 ? "row" : "rows"}`;
        detail = "You reached the row limit for this export. Your CSV is ready to download.";
      } else {
        headline = "Export partially completed";
        detail = state.canDownload
          ? "The export stopped before reaching the full target. Your CSV is ready to download."
          : "The export stopped before reaching the full target.";
      }
      break;
    case "canceled":
      headline = "Export canceled";
      detail = "The export was canceled and no file was produced.";
      break;
    case "expired":
      headline = "Export expired";
      detail = "This export expired. Start a new export to try again.";
      break;
    default:
      headline = "Export failed";
      detail = "The export could not be completed. No file is available.";
      break;
  }

  return {
    kind: "settled",
    status,
    progress,
    canCancel: false,
    canDownload: state.canDownload,
    downloadUrl: state.downloadUrl,
    headline,
    detail,
  };
}

/**
 * Maps a controller state to the view data the exporter UI renders. Kept pure
 * and browser-only; it never reads a cursor, billing identity, lease token, or
 * SocialCrawl response.
 */
export function toExportView(state: ExportControllerState): ExportView {
  if (state.operation === "settled") return settledView(state);

  const progress = state.job ? getExportProgress(state.job) : null;
  const base = {
    status: state.job?.status ?? null,
    progress,
    canDownload: state.canDownload,
    downloadUrl: state.downloadUrl,
  };

  switch (state.operation) {
    case "idle":
      return { ...base, kind: "idle", canCancel: false, headline: null, detail: null };
    case "creating":
      return { ...base, kind: "creating", canCancel: false, headline: "Creating export", detail: null };
    case "continuing":
    case "waiting":
    case "recovering":
      return { ...base, kind: "working", canCancel: true, headline: "Exporting followers", detail: null };
    case "canceling":
      return { ...base, kind: "working", canCancel: false, headline: "Canceling export", detail: null };
    case "error":
      if (state.error.code === "ACTIVE_EXPORT_JOB_EXISTS") {
        return {
          ...base,
          kind: "error",
          canCancel: false,
          headline: "Export already in progress",
          detail: state.error.message,
        };
      }
      return {
        ...base,
        kind: "error",
        canCancel: false,
        headline: "Export failed",
        detail: state.error.message,
      };
    default:
      return { ...base, kind: "idle", canCancel: false, headline: null, detail: null };
  }
}
