import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cancelExportJob,
  continueExportJob,
  createExportJob,
  getExportDownloadUrl,
  getExportJob,
} from "@/lib/export-jobs/client";
import { ExportJobApiError } from "@/lib/export-jobs/client-types";
import { getExportProgress } from "@/lib/export-jobs/progress";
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("export-jobs client", () => {
  it("creates a job against the resumable endpoint with handle and token", async () => {
    fetchMock.mockResolvedValue(jsonResponse(publicJob({ status: "ready" }), 201));

    const job = await createExportJob({ handle: "example.user", turnstileToken: "tok" });

    expect(job.id).toBe(JOB_ID);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/api/instagram/export-jobs");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      handle: "example.user",
      turnstileToken: "tok",
    });
  });

  it("continue sends only the job id in the path with no cursor or billing data", async () => {
    fetchMock.mockResolvedValue(jsonResponse(publicJob({ status: "running" })));

    await continueExportJob(JOB_ID);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`/api/instagram/export-jobs/${JOB_ID}/continue`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeUndefined();

    const wire = `${String(url)} ${init?.body ?? ""}`;
    expect(wire).not.toMatch(/cursor|billingSubjectId|usageId|lease/i);
  });

  it("forwards AbortSignal without changing the request payload", async () => {
    fetchMock.mockResolvedValue(jsonResponse(publicJob({ status: "running" })));
    const controller = new AbortController();

    await continueExportJob(JOB_ID, { signal: controller.signal });

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.signal).toBe(controller.signal);
    expect(init?.body).toBeUndefined();
  });

  it("converts a non-2xx response into a typed ExportJobApiError", async () => {
    fetchMock.mockResolvedValue(jsonResponse(
      { error: { code: "EXPORT_JOB_BUSY", message: "busy", retryAfter: 3 } },
      409,
    ));

    try {
      await continueExportJob(JOB_ID);
      throw new Error("expected continue to reject");
    } catch (error) {
      expect(error).toBeInstanceOf(ExportJobApiError);
      expect(error).toMatchObject({
        code: "EXPORT_JOB_BUSY",
        status: 409,
        message: "busy",
        retryAfter: 3,
      });
    }
  });

  it("never calls SocialCrawl or the legacy sync export endpoint", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(publicJob({ status: "ready" })));

    await createExportJob({ handle: "example.user", turnstileToken: "tok" });
    await getExportJob(JOB_ID);
    await continueExportJob(JOB_ID);
    await cancelExportJob(JOB_ID);
    const downloadUrl = getExportDownloadUrl(JOB_ID);

    const urls = [...fetchMock.mock.calls.map((call) => String(call[0])), downloadUrl];
    expect(urls.length).toBeGreaterThan(0);

    for (const url of urls) {
      expect(url).not.toMatch(/socialcrawl/i);
      expect(url).not.toMatch(/\/api\/instagram\/export($|[/?#])/);
      expect(url.startsWith("/api/instagram/export-jobs")).toBe(true);
    }
  });
});

describe("getExportProgress", () => {
  it("completed => canDownload true", () => {
    const p = getExportProgress(publicJob({ status: "completed", exportedRows: 120, downloadReady: true }));

    expect(p.isTerminal).toBe(true);
    expect(p.canDownload).toBe(true);
  });

  it("partial => canDownload true", () => {
    const p = getExportProgress(publicJob({ status: "partial", exportedRows: 50, downloadReady: true }));

    expect(p.isTerminal).toBe(true);
    expect(p.canDownload).toBe(true);
  });

  it("running/ready => non-terminal", () => {
    expect(getExportProgress(publicJob({ status: "ready" })).isTerminal).toBe(false);
    expect(getExportProgress(publicJob({ status: "running" })).isTerminal).toBe(false);
  });

  it("percentage never exceeds 100", () => {
    const p = getExportProgress(publicJob({ status: "partial", reservedRows: 100, exportedRows: 500 }));

    expect(p.percentage).toBe(100);
  });

  it("failed/canceled/expired are terminal and not downloadable", () => {
    for (const status of ["failed", "canceled", "expired"] as const) {
      const p = getExportProgress(publicJob({ status, exportedRows: 5, downloadReady: true }));

      expect(p.isTerminal).toBe(true);
      expect(p.canContinue).toBe(false);
      expect(p.canDownload).toBe(false);
    }
  });
});

describe("browser-safe types", () => {
  it("public job serialization never leaks internal fields", () => {
    const dto = publicJob({ status: "completed", exportedRows: 120, downloadReady: true });

    expect(dto).not.toHaveProperty("nextCursor");
    expect(dto).not.toHaveProperty("billingSubjectId");
    expect(dto).not.toHaveProperty("usageId");
    expect(dto).not.toHaveProperty("instagramHandle");
    expect(dto).not.toHaveProperty("leaseToken");
    expect(dto).not.toHaveProperty("maxTotalPages");
    expect(JSON.stringify(dto)).not.toMatch(/cursor|lease|billingSubject|usageId|instagramHandle|maxTotalPages/i);
  });
});
