import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ExportJobController,
  RUNNING_RECOVERY_WINDOW_MS,
  type ExportControllerState,
  type ExportJobControllerClient,
} from "@/lib/export-jobs/controller";
import { ExportJobApiError } from "@/lib/export-jobs/client-types";
import type { PublicExportJob } from "@/lib/export-jobs/types";

const JOB_ID = "00000000-0000-4000-8000-000000000001";
const CREATE_INPUT = { handle: "example.user", turnstileToken: "turnstile-token" };

function publicJob(overrides: Partial<PublicExportJob> = {}): PublicExportJob {
  return {
    id: JOB_ID,
    status: "ready",
    reservedRows: 500,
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

function terminalJob(
  status: "completed" | "partial" | "failed" | "canceled" | "expired",
  overrides: Partial<PublicExportJob> = {},
): PublicExportJob {
  const downloadable = status === "completed" || status === "partial";
  return publicJob({
    status,
    exportedRows: downloadable ? 100 : 0,
    hasMore: false,
    stopReason: status,
    downloadReady: downloadable,
    completedAt: "2026-09-12T00:10:00.000Z",
    ...overrides,
  });
}

function mockClient() {
  return {
    createExportJob: vi.fn<ExportJobControllerClient["createExportJob"]>(),
    getExportJob: vi.fn<ExportJobControllerClient["getExportJob"]>(),
    continueExportJob: vi.fn<ExportJobControllerClient["continueExportJob"]>(),
    cancelExportJob: vi.fn<ExportJobControllerClient["cancelExportJob"]>(),
    getExportDownloadUrl: vi.fn<ExportJobControllerClient["getExportDownloadUrl"]>((jobId) => (
      `/api/instagram/export-jobs/${jobId}/download`
    )),
  } satisfies ExportJobControllerClient;
}

function controller(client: ExportJobControllerClient, maxRunningPolls = 3) {
  return new ExportJobController({
    client,
    retryDelaysMs: [1_000, 2_000, 4_000],
    maxRunningPolls,
  });
}

async function flushRun(run: Promise<ExportControllerState>) {
  await vi.runAllTimersAsync();
  return run;
}

async function flushMicrotasks() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("normal continue loop", () => {
  it("creates a ready job, continues it and settles completed", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockResolvedValue(terminalJob("completed"));
    const exportController = controller(client);

    const state = await exportController.createAndRun(CREATE_INPUT);

    expect(state.operation).toBe("settled");
    expect(state.job?.status).toBe("completed");
    expect(state.canDownload).toBe(true);
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
    expect(client.getExportJob).not.toHaveBeenCalled();
  });

  it("continues multiple batches, including backend running responses", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob
      .mockResolvedValueOnce(publicJob({ status: "running", pagesFetched: 2, exportedRows: 100 }))
      .mockResolvedValueOnce(publicJob({ status: "running", pagesFetched: 4, exportedRows: 200 }))
      .mockResolvedValueOnce(terminalJob("completed", { pagesFetched: 5, exportedRows: 250 }));
    const exportController = controller(client);

    const state = await exportController.createAndRun(CREATE_INPUT);

    expect(state.job).toMatchObject({ status: "completed", pagesFetched: 5 });
    expect(client.continueExportJob).toHaveBeenCalledTimes(3);
    expect(client.getExportJob).not.toHaveBeenCalled();
  });

  it("stops on partial and exposes a download URL", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockResolvedValue(terminalJob("partial"));
    const exportController = controller(client);

    const state = await exportController.createAndRun(CREATE_INPUT);

    expect(state).toMatchObject({ operation: "settled", canDownload: true });
    expect(exportController.getDownloadUrl()).toBe(
      `/api/instagram/export-jobs/${JOB_ID}/download`,
    );
  });

  it.each(["failed", "canceled", "expired"] as const)(
    "stops on %s without another continue",
    async (status) => {
      const client = mockClient();
      client.createExportJob.mockResolvedValue(publicJob());
      client.continueExportJob.mockResolvedValue(terminalJob(status));
      const exportController = controller(client);

      const state = await exportController.createAndRun(CREATE_INPUT);

      expect(state.job?.status).toBe(status);
      expect(state.canDownload).toBe(false);
      expect(client.continueExportJob).toHaveBeenCalledTimes(1);
    },
  );
});

describe("large resumable exports", () => {
  it.each([
    { reservedRows: 3_000, rowsPerPage: 50, expectedPages: 60 },
    { reservedRows: 8_000, rowsPerPage: 45, expectedPages: 178 },
  ])(
    "drives a $reservedRows-row mocked export to its exact terminal allowance",
    async ({ reservedRows, rowsPerPage, expectedPages }) => {
      const client = mockClient();
      let pagesFetched = 0;
      let exportedRows = 0;
      const observedPageDeltas: number[] = [];

      client.createExportJob.mockResolvedValue(publicJob({ reservedRows }));
      client.continueExportJob.mockImplementation(async () => {
        const previousPages = pagesFetched;
        pagesFetched = Math.min(expectedPages, pagesFetched + 2);
        exportedRows = Math.min(reservedRows, pagesFetched * rowsPerPage);
        observedPageDeltas.push(pagesFetched - previousPages);

        if (exportedRows === reservedRows) {
          return terminalJob("completed", {
            reservedRows,
            exportedRows,
            pagesFetched,
            stopReason: "allowance_reached",
          });
        }

        return publicJob({
          status: "running",
          reservedRows,
          exportedRows,
          pagesFetched,
        });
      });
      const exportController = controller(client);

      const state = await exportController.createAndRun(CREATE_INPUT);

      expect(state).toMatchObject({
        operation: "settled",
        job: {
          status: "completed",
          reservedRows,
          exportedRows: reservedRows,
          pagesFetched: expectedPages,
        },
      });
      const continuedJobIds = client.continueExportJob.mock.calls.map(([jobId]) => jobId);
      expect(client.createExportJob).toHaveBeenCalledTimes(1);
      expect(client.continueExportJob).toHaveBeenCalledTimes(Math.ceil(expectedPages / 2));
      expect(new Set(continuedJobIds)).toEqual(new Set([JOB_ID]));
      expect(continuedJobIds.every((jobId) => jobId === JOB_ID)).toBe(true);
      expect(Math.max(...observedPageDeltas)).toBeLessThanOrEqual(2);
      expect(client.getExportJob).not.toHaveBeenCalled();
    },
  );
});

describe("response-loss and busy recovery", () => {
  it("GETs server truth after a lost continue response before continuing", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(terminalJob("completed", { pagesFetched: 4, exportedRows: 200 }));
    client.getExportJob.mockResolvedValue(
      publicJob({ status: "ready", pagesFetched: 2, exportedRows: 100 }),
    );
    const exportController = controller(client);

    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.job?.status).toBe("completed");
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).toHaveBeenCalledTimes(2);
    expect(client.getExportJob).toHaveBeenCalledTimes(1);
    expect(client.getExportJob.mock.invocationCallOrder[0]).toBeLessThan(
      client.continueExportJob.mock.invocationCallOrder[1],
    );
  });

  it("does not continue again when GET after response loss is completed", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockRejectedValueOnce(new TypeError("response lost"));
    client.getExportJob.mockResolvedValue(terminalJob("completed", { pagesFetched: 2 }));
    const exportController = controller(client);

    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.job?.status).toBe("completed");
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
  });

  it("handles busy as wait, running poll, ready, then continue", async () => {
    const client = mockClient();
    const states: ExportControllerState[] = [];
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob
      .mockRejectedValueOnce(new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy"))
      .mockResolvedValueOnce(terminalJob("completed"));
    client.getExportJob
      .mockResolvedValueOnce(publicJob({ status: "running" }))
      .mockResolvedValueOnce(publicJob({ status: "ready", pagesFetched: 2 }));
    const exportController = controller(client);
    exportController.subscribe((state) => states.push(state));

    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.job?.status).toBe("completed");
    expect(client.getExportJob).toHaveBeenCalledTimes(2);
    expect(states.some((item) => item.operation === "waiting" && item.waitReason === "busy")).toBe(true);
    expect(states.some((item) => item.operation === "waiting" && item.waitReason === "running")).toBe(true);
  });

  it("stops when busy recovery GET returns terminal", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockRejectedValue(
      new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy"),
    );
    client.getExportJob.mockResolvedValue(terminalJob("partial"));
    const exportController = controller(client);

    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.job?.status).toBe("partial");
    expect(state.canDownload).toBe(true);
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
  });

  it("uses a bounded continue probe when GET remains running after lease release", async () => {
    const client = mockClient();
    client.getExportJob.mockResolvedValue(publicJob({ status: "running", pagesFetched: 2 }));
    client.continueExportJob.mockResolvedValue(terminalJob("completed", { pagesFetched: 4 }));
    const exportController = controller(client, 3);

    const state = await flushRun(exportController.recoverExportJob(JOB_ID));

    expect(state.job?.status).toBe("completed");
    expect(client.getExportJob).toHaveBeenCalledTimes(4);
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
  });
});

describe("single-run and cancel behavior", () => {
  it("returns the same in-flight run for a double start", async () => {
    const client = mockClient();
    let resolveContinue!: (job: PublicExportJob) => void;
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockReturnValue(new Promise((resolve) => {
      resolveContinue = resolve;
    }));
    const exportController = controller(client);

    const first = exportController.createAndRun(CREATE_INPUT);
    const second = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();

    expect(second).toBe(first);
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
    resolveContinue(terminalJob("completed"));
    await first;
  });

  it("cancel during retry wait aborts the wait and prevents more continue calls", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockRejectedValue(
      new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy"),
    );
    client.cancelExportJob.mockResolvedValue(terminalJob("canceled"));
    const exportController = controller(client);

    const run = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();
    expect(exportController.getState().operation).toBe("waiting");

    const canceled = await exportController.cancel();
    await run;
    await vi.runAllTimersAsync();

    expect(canceled.job?.status).toBe("canceled");
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
    expect(client.getExportJob).not.toHaveBeenCalled();
  });

  it("cancel during an in-flight continue accepts DELETE server truth", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockImplementation((_jobId, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener("abort", () => {
        reject(new DOMException("aborted", "AbortError"));
      }, { once: true });
    }));
    client.cancelExportJob.mockResolvedValue(terminalJob("partial", { exportedRows: 50 }));
    const exportController = controller(client);

    const run = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();
    expect(exportController.getState().operation).toBe("continuing");

    const canceled = await exportController.cancel();
    await run;

    expect(canceled.job?.status).toBe("partial");
    expect(canceled.canDownload).toBe(true);
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
  });

  it("recovers server truth when the cancel response is lost", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockImplementation((_jobId, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener("abort", () => reject(
        new DOMException("aborted", "AbortError"),
      ), { once: true });
    }));
    client.cancelExportJob.mockRejectedValue(new TypeError("response lost"));
    client.getExportJob.mockResolvedValue(terminalJob("completed"));
    const exportController = controller(client);

    const run = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();
    const canceled = await exportController.cancel();
    await run;

    expect(canceled.job?.status).toBe("completed");
    expect(client.getExportJob).toHaveBeenCalledTimes(1);
  });
});

describe("refresh recovery and retry bounds", () => {
  it("recovers ready and continues", async () => {
    const client = mockClient();
    client.getExportJob.mockResolvedValue(publicJob({ status: "ready", pagesFetched: 2 }));
    client.continueExportJob.mockResolvedValue(terminalJob("completed"));
    const exportController = controller(client);

    const state = await exportController.recoverExportJob(JOB_ID);

    expect(state.job?.status).toBe("completed");
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
    expect(client.createExportJob).not.toHaveBeenCalled();
  });

  it("recovers running by polling ready before continuing", async () => {
    const client = mockClient();
    client.getExportJob
      .mockResolvedValueOnce(publicJob({ status: "running" }))
      .mockResolvedValueOnce(publicJob({ status: "ready", pagesFetched: 2 }));
    client.continueExportJob.mockResolvedValue(terminalJob("completed"));
    const exportController = controller(client);

    const state = await flushRun(exportController.recoverExportJob(JOB_ID));

    expect(state.job?.status).toBe("completed");
    expect(client.getExportJob).toHaveBeenCalledTimes(2);
    expect(client.continueExportJob).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["completed", true],
    ["partial", true],
    ["failed", false],
    ["canceled", false],
    ["expired", false],
  ] as const)("recovers terminal %s without continue", async (status, canDownload) => {
    const client = mockClient();
    client.getExportJob.mockResolvedValue(terminalJob(status));
    const exportController = controller(client);

    const state = await exportController.recoverExportJob(JOB_ID);

    expect(state).toMatchObject({ operation: "settled", canDownload });
    expect(client.continueExportJob).not.toHaveBeenCalled();
  });

  it("retries initial recovery GET with finite backoff", async () => {
    const client = mockClient();
    client.getExportJob
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new ExportJobApiError("UPSTREAM_UNAVAILABLE", 503, "temporary"))
      .mockResolvedValueOnce(terminalJob("completed"));
    const exportController = controller(client);

    const state = await flushRun(exportController.recoverExportJob(JOB_ID));

    expect(state.job?.status).toBe("completed");
    expect(client.getExportJob).toHaveBeenCalledTimes(3);
  });

  it.each([
    {
      label: "network error",
      makeError: () => new TypeError("persistent network failure"),
      expectedCode: "NETWORK_ERROR" as const,
      expectedMessage: "persistent network failure",
    },
    {
      label: "retryable 5xx",
      makeError: () => new ExportJobApiError(
        "UPSTREAM_UNAVAILABLE",
        503,
        "persistent upstream failure",
      ),
      expectedCode: "UPSTREAM_UNAVAILABLE" as const,
      expectedMessage: "persistent upstream failure",
    },
  ])(
    "keeps the ordinary failure budget across no-progress ready GETs: $label",
    async ({ makeError, expectedCode, expectedMessage }) => {
      const client = mockClient();
      client.createExportJob.mockResolvedValue(publicJob());
      client.continueExportJob.mockImplementation(async () => {
        throw makeError();
      });
      client.getExportJob.mockResolvedValue(publicJob({ status: "ready" }));
      const exportController = controller(client);
      const startedAt = Date.now();

      const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

      expect(state.operation).toBe("error");
      if (state.operation === "error") {
        expect(state.error.code).toBe(expectedCode);
        expect(state.error.message).toBe(expectedMessage);
      }
      expect(Date.now() - startedAt).toBeLessThan(RUNNING_RECOVERY_WINDOW_MS);
      expect(client.createExportJob).toHaveBeenCalledTimes(1);
      expect(client.continueExportJob).toHaveBeenCalledTimes(4);
      expect(client.getExportJob).toHaveBeenCalledTimes(3);
      expect(client.continueExportJob.mock.calls.every(([jobId]) => jobId === JOB_ID)).toBe(true);
      expect(client.getExportJob.mock.calls.every(([jobId]) => jobId === JOB_ID)).toBe(true);
    },
  );

  it("keeps BUSY outside the ordinary failure budget for the live lease window", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockRejectedValue(
      new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy"),
    );
    client.getExportJob.mockResolvedValue(publicJob({ status: "running" }));
    client.cancelExportJob.mockResolvedValue(terminalJob("canceled"));
    const exportController = controller(client);

    const run = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(75_000);

    expect(exportController.getState().operation).not.toBe("error");
    expect(client.continueExportJob.mock.calls.length).toBeGreaterThan(3);
    const canceled = await exportController.cancel();
    await run;
    expect(canceled.job?.status).toBe("canceled");
  });

  it("stops busy/running recovery only after the lease-safe window", async () => {
    const client = mockClient();
    client.createExportJob.mockResolvedValue(publicJob());
    client.continueExportJob.mockRejectedValue(
      new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy"),
    );
    client.getExportJob.mockResolvedValue(publicJob({ status: "running" }));
    const exportController = controller(client, 1);
    const startedAt = Date.now();

    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.operation).toBe("error");
    if (state.operation === "error") expect(state.error.code).toBe("EXPORT_JOB_BUSY");
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(RUNNING_RECOVERY_WINDOW_MS);
    expect(client.continueExportJob.mock.calls.length).toBeLessThan(20);
    expect(client.getExportJob.mock.calls.length).toBeLessThan(20);
  });

  it("does not retry a not-found recovery", async () => {
    const client = mockClient();
    client.getExportJob.mockRejectedValue(
      new ExportJobApiError("EXPORT_JOB_NOT_FOUND", 404, "not found"),
    );
    const exportController = controller(client);

    const state = await exportController.recoverExportJob(JOB_ID);

    expect(state.operation).toBe("error");
    expect(client.getExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).not.toHaveBeenCalled();
  });

  it("never retries create when its response is lost", async () => {
    const client = mockClient();
    client.createExportJob.mockRejectedValue(new TypeError("response lost"));
    const exportController = controller(client);

    const state = await exportController.createAndRun(CREATE_INPUT);

    expect(state.operation).toBe("error");
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).not.toHaveBeenCalled();
    expect(client.getExportJob).not.toHaveBeenCalled();
  });

  it("shows the daily export limit message without retrying or creating another job", async () => {
    const client = mockClient();
    const message = "You've reached today's export limit. You can start up to 3 new exports per day. Please try again tomorrow.";
    client.createExportJob.mockRejectedValue(
      new ExportJobApiError("DAILY_EXPORT_LIMIT_REACHED", 429, message, 3600),
    );
    const exportController = controller(client);

    const state = await exportController.createAndRun(CREATE_INPUT);

    expect(state).toMatchObject({
      operation: "error",
      error: { code: "DAILY_EXPORT_LIMIT_REACHED", message, retryable: false },
    });
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).not.toHaveBeenCalled();
    expect(client.getExportJob).not.toHaveBeenCalled();
  });

  it("shows an active-job conflict without retrying or creating another job", async () => {
    const client = mockClient();
    const message = "An export is already in progress. Please resume or wait for it to finish.";
    client.createExportJob.mockRejectedValue(
      new ExportJobApiError("ACTIVE_EXPORT_JOB_EXISTS", 409, message),
    );
    const exportController = controller(client);

    const state = await exportController.createAndRun(CREATE_INPUT);

    expect(state).toMatchObject({
      operation: "error",
      error: { code: "ACTIVE_EXPORT_JOB_EXISTS", message, retryable: false },
    });
    expect(client.createExportJob).toHaveBeenCalledTimes(1);
    expect(client.continueExportJob).not.toHaveBeenCalled();
    expect(client.getExportJob).not.toHaveBeenCalled();
  });
});

describe("browser-safe controller boundary", () => {
  it("passes only job id to get, continue and cancel client methods", async () => {
    const client = mockClient();
    client.getExportJob.mockResolvedValue(publicJob({ status: "ready" }));
    client.continueExportJob.mockResolvedValue(terminalJob("completed"));
    const exportController = controller(client);

    await exportController.recoverExportJob(JOB_ID);

    expect(client.getExportJob.mock.calls[0][0]).toBe(JOB_ID);
    expect(client.continueExportJob.mock.calls[0][0]).toBe(JOB_ID);
    const serializedCalls = JSON.stringify([
      client.getExportJob.mock.calls,
      client.continueExportJob.mock.calls,
      client.cancelExportJob.mock.calls,
    ]);
    expect(serializedCalls).not.toMatch(/cursor|billingSubjectId|usageId|leaseToken|socialcrawl/i);
  });
});
