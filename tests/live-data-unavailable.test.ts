import { readFile } from "node:fs/promises";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LiveDataUnavailableNotice } from "@/components/live-data-unavailable-notice";
import {
  isLiveDataUnavailable,
  LIVE_DATA_UNAVAILABLE_TITLE,
} from "@/lib/client/live-data-unavailable";

const [trackerSource, followingViewerSource, exporterSource] = await Promise.all([
  readFile(new URL("../components/follower-tracker.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/following-viewer.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/instagram-exporter.tsx", import.meta.url), "utf8"),
]);

describe("live data unavailable notice", () => {
  it("recognizes only UPSTREAM_UNAVAILABLE as the live-service state", () => {
    expect(isLiveDataUnavailable("UPSTREAM_UNAVAILABLE")).toBe(true);

    for (const code of [
      "RATE_LIMITED",
      "INSUFFICIENT_CREDITS",
      "ACCOUNT_NOT_FOUND",
      "PRIVATE_ACCOUNT",
      "CONFIGURATION_ERROR",
    ]) {
      expect(isLiveDataUnavailable(code)).toBe(false);
    }
  });

  it("renders the shared live-data notice and tracker history reassurance", () => {
    const generic = renderToStaticMarkup(createElement(LiveDataUnavailableNotice));
    const tracker = renderToStaticMarkup(createElement(LiveDataUnavailableNotice, {
      savedHistoryAvailable: true,
    }));

    expect(generic).toContain(LIVE_DATA_UNAVAILABLE_TITLE);
    expect(generic).toContain("Live data checks are temporarily paused.");
    expect(generic).toContain("Please try again later.");
    expect(tracker).toContain(
      "Live checks are temporarily paused while our data provider recovers. Your saved tracking history is still available.",
    );
  });

  it("uses the shared notice for Tracker, Following Viewer, and homepage profile lookup", () => {
    for (const source of [trackerSource, followingViewerSource, exporterSource]) {
      expect(source).toContain("<LiveDataUnavailableNotice");
      expect(source).toContain("isLiveDataUnavailable(");
    }
  });

  it("keeps Tracker saved-account and history controls outside the live-error notice", () => {
    expect(trackerSource).toContain("trackedAccounts.length > 0");
    expect(trackerSource).toContain("handleViewHistory");
    expect(trackerSource).toContain('method: "GET"');
    expect(trackerSource).toContain("Follower Growth");
    expect(trackerSource).toContain("History");
    expect(trackerSource).toContain("handleExportCsv");
  });

  it("preserves Following Viewer cache results and does not add provider health polling", () => {
    expect(followingViewerSource).toContain("payload.cacheHit");
    expect(followingViewerSource).toContain("rows.length > 0");

    for (const source of [trackerSource, followingViewerSource, exporterSource]) {
      expect(source).not.toMatch(/\/v1\/status|setInterval\s*\(/);
    }
  });
});
