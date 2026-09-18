import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ExportJobController,
  type ExportControllerState,
  type ExportJobControllerClient,
} from "@/lib/export-jobs/controller";
import { ExportJobApiError, type CreateExportJobInput } from "@/lib/export-jobs/client-types";
import type { PublicExportJob } from "@/lib/export-jobs/types";

const JOB_ID = "00000000-0000-4000-8000-000000000001";
const CREATE_INPUT: CreateExportJobInput = { handle: "example.user", turnstileToken: "turnstile-token" };

/**
 * The production Supabase lease window (see `claim_export_job_batch`
 * `DEFAULT_LEASE_SECONDS`). A job whose in-flight batch holds this lease is still
 * legitimately alive; the controller must not declare it failed before the lease
 * can expire.
 */
const SUPABASE_LEASE_MS = 75_000;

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
    activeExpiresAt: "2026-09-15T01:00:00.000Z",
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
    completedAt: "2026-09-15T00:10:00.000Z",
    ...overrides,
  });
}

type Kind = "create" | "get" | "continue" | "cancel";
type RespondKind = Exclude<Kind, "create">;
type ScriptEntry = { kind: "resolve"; job: PublicExportJob } | { kind: "reject"; error: unknown };

interface ObservedProgress {
  pagesFetched: number;
  exportedRows: number;
}

/**
 * A fully scripted + recording client. It never touches the network and records
 * call counts, observed job ids, and the pages/rows seen on every get/continue/
 * cancel response, so tests can prove a single job id is reused across the whole
 * resumable run.
 */
function makeScriptedClient(
  defaults?: Partial<Record<RespondKind, () => PublicExportJob>>,
) {
  const scripts: Record<Kind, ScriptEntry[]> = {
    create: [],
    get: [],
    continue: [],
    cancel: [],
  };
  const counters: Record<Kind, number> = { create: 0, get: 0, continue: 0, cancel: 0 };
  const jobIds: Record<RespondKind, string[]> = { get: [], continue: [], cancel: [] };
  const observed: Record<RespondKind, ObservedProgress[]> = {
    get: [],
    continue: [],
    cancel: [],
  };

  async function respond(kind: RespondKind, jobId: string): Promise<PublicExportJob> {
    counters[kind] += 1;
    jobIds[kind].push(jobId);
    const entry = scripts[kind].shift();
    if (entry) {
      if (entry.kind === "reject") throw entry.error;
      observed[kind].push({
        pagesFetched: entry.job.pagesFetched,
        exportedRows: entry.job.exportedRows,
      });
      return entry.job;
    }
    const fallback = defaults?.[kind];
    if (!fallback) throw new Error(`Unscripted ${kind} call #${counters[kind]}.`);
    const job = fallback();
    observed[kind].push({ pagesFetched: job.pagesFetched, exportedRows: job.exportedRows });
    return job;
  }

  const client: ExportJobControllerClient = {
    createExportJob: vi.fn(async () => {
      counters.create += 1;
      const entry = scripts.create.shift();
      if (!entry) throw new Error(`Unscripted create call #${counters.create}.`);
      if (entry.kind === "reject") throw entry.error;
      return entry.job;
    }),
    getExportJob: vi.fn(async (jobId: string) => respond("get", jobId)),
    continueExportJob: vi.fn(async (jobId: string) => respond("continue", jobId)),
    cancelExportJob: vi.fn(async (jobId: string) => respond("cancel", jobId)),
    getExportDownloadUrl: vi.fn((jobId: string) => `/api/instagram/export-jobs/${jobId}/download`),
  };

  return { client, scripts, counters, jobIds, observed };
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
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

/** Advances fake time in fixed steps until the controller errors, or the cap. */
async function advanceUntilError(
  exportController: ExportJobController,
  stepMs: number,
  maxMs: number,
): Promise<number | null> {
  let elapsed = 0;
  while (elapsed < maxMs) {
    await vi.advanceTimersByTimeAsync(stepMs);
    elapsed += stepMs;
    await flushMicrotasks();
    if (exportController.getState().operation === "error") return elapsed;
  }
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("resumable export regression: premature failure under a live lease", () => {
  it("CASE 1: recovers a lost continue response while the server stays running, then settles", async () => {
    const { client, scripts, counters, jobIds, observed } = makeScriptedClient();
    scripts.create.push({ kind: "resolve", job: publicJob() });
    scripts.continue.push({ kind: "reject", error: new TypeError("fetch failed") });
    scripts.continue.push({
      kind: "resolve",
      job: terminalJob("completed", { pagesFetched: 4, exportedRows: 200 }),
    });
    scripts.get.push({ kind: "resolve", job: publicJob({ status: "running", pagesFetched: 0, exportedRows: 0 }) });
    scripts.get.push({ kind: "resolve", job: publicJob({ status: "running", pagesFetched: 0, exportedRows: 0 }) });
    scripts.get.push({ kind: "resolve", job: publicJob({ status: "running", pagesFetched: 2, exportedRows: 100 }) });

    const exportController = controller(client);
    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.operation).toBe("settled");
    expect(state.job?.status).toBe("completed");
    expect(state.job?.pagesFetched).toBe(4);
    expect(counters.continue).toBe(2);
    expect(counters.get).toBe(3);
    expect(jobIds.continue).toEqual([JOB_ID, JOB_ID]);
    expect(jobIds.get).toEqual([JOB_ID, JOB_ID, JOB_ID]);
    expect(observed.get).toEqual([
      { pagesFetched: 0, exportedRows: 0 },
      { pagesFetched: 0, exportedRows: 0 },
      { pagesFetched: 2, exportedRows: 100 },
    ]);
  });

  it("CASE 2: does not permanently fail while a sustained busy lease is still alive (< 75s)", async () => {
    const { client, scripts } = makeScriptedClient({
      get: () => publicJob({ status: "running" }),
      continue: () => {
        throw new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy");
      },
    });
    scripts.create.push({ kind: "resolve", job: publicJob() });

    const exportController = controller(client);
    const run = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();

    // The job is genuinely still alive (a 75s Supabase lease is held by an
    // in-flight batch). The controller must not give up before that lease ends.
    const errorAt = await advanceUntilError(exportController, 1_000, SUPABASE_LEASE_MS);

    expect(errorAt).toBeNull();
    if (errorAt !== null) await run;
  });

  it("CASE 3: recognizes server progress after a lost continue and never replays the old page", async () => {
    const { client, scripts, counters, jobIds, observed } = makeScriptedClient({
      get: () => publicJob({ status: "running", pagesFetched: 2, exportedRows: 100 }),
    });
    scripts.create.push({ kind: "resolve", job: publicJob() });
    scripts.continue.push({ kind: "reject", error: new TypeError("response lost") });
    scripts.continue.push({
      kind: "resolve",
      job: terminalJob("completed", { pagesFetched: 4, exportedRows: 200 }),
    });

    const exportController = controller(client);
    const state = await flushRun(exportController.createAndRun(CREATE_INPUT));

    expect(state.operation).toBe("settled");
    expect(state.job?.status).toBe("completed");
    expect(state.job?.pagesFetched).toBe(4);
    expect(state.job?.exportedRows).toBe(200);
    // The successful continue returned pagesFetched 4 (advanced past the 2 seen
    // by GET), so the old 2-page checkpoint was not replayed or duplicated.
    expect(observed.continue).toEqual([{ pagesFetched: 4, exportedRows: 200 }]);
    expect(counters.continue).toBe(2);
    expect(counters.get).toBe(3);
    expect(jobIds.continue.every((id) => id === JOB_ID)).toBe(true);
    expect(jobIds.get.every((id) => id === JOB_ID)).toBe(true);
  });

  it("CASE 4: refresh recovery of a running job stays non-terminal for the full lease", async () => {
    const { client, counters } = makeScriptedClient({
      get: () => publicJob({ status: "running" }),
      continue: () => {
        throw new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy");
      },
    });

    const exportController = controller(client);
    const run = exportController.recoverExportJob(JOB_ID);
    await flushMicrotasks();

    // The recovered job is running with its lease still held. It must not be
    // declared failed before that lease can legitimately expire.
    const errorAt = await advanceUntilError(exportController, 1_000, SUPABASE_LEASE_MS);

    expect(errorAt).toBeNull();
    expect(counters.continue).toBeLessThan(5);
    if (errorAt !== null) await run;
  });

  it("CASE 5: cancel during a running recovery aborts the poll and prevents further continue", async () => {
    const { client, scripts, counters, jobIds } = makeScriptedClient({
      get: () => publicJob({ status: "running" }),
    });
    scripts.cancel.push({ kind: "resolve", job: terminalJob("canceled") });

    const exportController = controller(client);
    const run = exportController.recoverExportJob(JOB_ID);
    await flushMicrotasks();
    expect(exportController.getState().operation).toBe("waiting");

    const canceled = await exportController.cancel();
    await run;
    await vi.advanceTimersByTimeAsync(100_000);

    expect(canceled.job?.status).toBe("canceled");
    expect(counters.cancel).toBe(1);
    expect(counters.continue).toBe(0);
    expect(counters.get).toBe(1);
    expect(jobIds.cancel).toEqual([JOB_ID]);
  });

  it("CASE 6: never mistakes a busy running job for a permanent server failure before 75s", async () => {
    // Mirrors the production incident: job created, then the lease stays held by
    // an in-flight first batch that has not yet checkpointed a single page.
    const { client, scripts, counters, jobIds } = makeScriptedClient({
      get: () => publicJob({
        status: "running",
        reservedRows: 3181,
        exportedRows: 0,
        pagesFetched: 0,
        creditsUsed: 0,
      }),
      continue: () => {
        throw new ExportJobApiError("EXPORT_JOB_BUSY", 409, "busy");
      },
    });
    scripts.create.push({
      kind: "resolve",
      job: publicJob({ status: "ready", reservedRows: 3181, exportedRows: 0 }),
    });

    const exportController = controller(client);
    const run = exportController.createAndRun(CREATE_INPUT);
    await flushMicrotasks();

    const errorAt = await advanceUntilError(exportController, 1_000, SUPABASE_LEASE_MS);

    expect(errorAt).toBeNull();
    expect(jobIds.continue.every((id) => id === JOB_ID)).toBe(true);
    expect(counters.get).toBeGreaterThan(0);
    if (errorAt !== null) await run;
  });
});
