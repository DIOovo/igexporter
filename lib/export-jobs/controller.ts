import {
  cancelExportJob,
  continueExportJob,
  createExportJob,
  getExportDownloadUrl,
  getExportJob,
  type ExportJobRequestOptions,
} from "@/lib/export-jobs/client";
import {
  ExportJobApiError,
  type CreateExportJobInput,
  type PublicExportJob,
} from "@/lib/export-jobs/client-types";
import { getExportProgress } from "@/lib/export-jobs/progress";
import type { AppErrorCode } from "@/types/instagram";

const DEFAULT_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;
const DEFAULT_MAX_RUNNING_POLLS = 3;
// The server lease is currently 75 seconds. Keep the browser recovery window
// longer than that lease so a healthy in-flight batch is never treated as a
// permanent request failure while it can still checkpoint or release its lease.
export const RUNNING_RECOVERY_WINDOW_MS = 90_000;
const RUNNING_RECOVERY_POLL_INTERVAL_MS = 6_000;

export type ExportControllerOperation =
  | "idle"
  | "creating"
  | "continuing"
  | "waiting"
  | "recovering"
  | "canceling"
  | "settled"
  | "error";

export type ExportControllerWaitReason =
  | "network"
  | "server"
  | "busy"
  | "running";

export interface ExportControllerFailure {
  code: AppErrorCode;
  message: string;
  retryable: boolean;
}

interface StateBase {
  job: PublicExportJob | null;
  canDownload: boolean;
  downloadUrl: string | null;
}

export type ExportControllerState =
  | (StateBase & { operation: "idle" })
  | (StateBase & { operation: "creating" })
  | (StateBase & { operation: "continuing" })
  | (StateBase & {
      operation: "waiting";
      waitReason: ExportControllerWaitReason;
      delayMs: number;
      attempt: number;
    })
  | (StateBase & { operation: "recovering"; attempt: number })
  | (StateBase & { operation: "canceling" })
  | (StateBase & { operation: "settled" })
  | (StateBase & { operation: "error"; error: ExportControllerFailure });

export interface ExportJobControllerClient {
  createExportJob(
    input: CreateExportJobInput,
    options?: ExportJobRequestOptions,
  ): Promise<PublicExportJob>;
  getExportJob(jobId: string, options?: ExportJobRequestOptions): Promise<PublicExportJob>;
  continueExportJob(jobId: string, options?: ExportJobRequestOptions): Promise<PublicExportJob>;
  cancelExportJob(jobId: string, options?: ExportJobRequestOptions): Promise<PublicExportJob>;
  getExportDownloadUrl(jobId: string): string;
}

export interface ExportJobControllerOptions {
  client?: ExportJobControllerClient;
  retryDelaysMs?: readonly number[];
  maxRunningPolls?: number;
  runningRecoveryWindowMs?: number;
  runningRecoveryPollIntervalMs?: number;
  sleep?: (delayMs: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}

type StateListener = (state: ExportControllerState) => void;
type NextAction = "continue" | "get";

const defaultClient: ExportJobControllerClient = {
  createExportJob,
  getExportJob,
  continueExportJob,
  cancelExportJob,
  getExportDownloadUrl,
};

function defaultSleep(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("The operation was aborted.", "AbortError"));
      return;
    }

    const timeout = setTimeout(resolve, delayMs);
    signal.addEventListener("abort", () => {
      clearTimeout(timeout);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    }, { once: true });
  });
}

function isTerminal(job: PublicExportJob): boolean {
  return getExportProgress(job).isTerminal;
}

function madeProgress(previous: PublicExportJob, current: PublicExportJob): boolean {
  return current.pagesFetched > previous.pagesFetched
    || current.exportedRows > previous.exportedRows
    || isTerminal(current);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function failureFrom(error: unknown): ExportControllerFailure {
  if (error instanceof ExportJobApiError) {
    return {
      code: error.code,
      message: error.message,
      retryable: isRetryable(error),
    };
  }
  return {
    code: "NETWORK_ERROR",
    message: error instanceof Error ? error.message : "A network error interrupted the export.",
    retryable: true,
  };
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof ExportJobApiError)) {
    return error instanceof TypeError || (error instanceof Error && error.name === "NetworkError");
  }
  if (error.code === "EXPORT_JOB_BUSY") return true;
  if ([
    "CONFIGURATION_ERROR",
    "INSUFFICIENT_CREDITS",
    "ALLOWANCE_EXHAUSTED",
    "ACTIVE_EXPORT_JOB_EXISTS",
    "EXPORT_JOB_NOT_FOUND",
    "EXPORT_JOB_NOT_DOWNLOADABLE",
  ].includes(error.code)) return false;
  return error.status >= 500
    || error.code === "NETWORK_ERROR"
    || error.code === "RATE_LIMITED"
    || error.code === "UPSTREAM_UNAVAILABLE";
}

function waitReason(error: unknown): ExportControllerWaitReason {
  if (error instanceof ExportJobApiError && error.code === "EXPORT_JOB_BUSY") return "busy";
  if (error instanceof ExportJobApiError) return "server";
  return "network";
}

function isBusyError(error: unknown): error is ExportJobApiError {
  return error instanceof ExportJobApiError && error.code === "EXPORT_JOB_BUSY";
}

export class ExportJobController {
  private readonly client: ExportJobControllerClient;
  private readonly retryDelaysMs: readonly number[];
  private readonly maxRunningPolls: number;
  private readonly runningRecoveryWindowMs: number;
  private readonly runningRecoveryPollIntervalMs: number;
  private readonly sleep: (delayMs: number, signal: AbortSignal) => Promise<void>;
  private readonly now: () => number;
  private readonly listeners = new Set<StateListener>();
  private state: ExportControllerState = {
    operation: "idle",
    job: null,
    canDownload: false,
    downloadUrl: null,
  };
  private activeRun: Promise<ExportControllerState> | null = null;
  private activeCancel: Promise<ExportControllerState> | null = null;
  private activeAbortController: AbortController | null = null;
  private runId = 0;

  constructor(options: ExportJobControllerOptions = {}) {
    this.client = options.client ?? defaultClient;
    this.retryDelaysMs = options.retryDelaysMs?.length
      ? [...options.retryDelaysMs]
      : DEFAULT_RETRY_DELAYS_MS;
    this.maxRunningPolls = Math.max(1, options.maxRunningPolls ?? DEFAULT_MAX_RUNNING_POLLS);
    this.runningRecoveryWindowMs = Math.max(
      1,
      options.runningRecoveryWindowMs ?? RUNNING_RECOVERY_WINDOW_MS,
    );
    this.runningRecoveryPollIntervalMs = Math.max(
      1,
      options.runningRecoveryPollIntervalMs ?? RUNNING_RECOVERY_POLL_INTERVAL_MS,
    );
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
  }

  getState(): ExportControllerState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  createAndRun(input: CreateExportJobInput): Promise<ExportControllerState> {
    if (this.activeRun) return this.activeRun;
    if (this.activeCancel) return this.activeCancel;
    const id = ++this.runId;
    this.setState({ operation: "creating", job: null, canDownload: false, downloadUrl: null });
    return this.startRun(id, async () => {
      try {
        const job = await this.request(id, (options) => this.client.createExportJob(input, options));
        if (!this.isCurrent(id)) return this.state;
        return this.drive(job, "continue", id);
      } catch (error) {
        if (!this.isCurrent(id) || isAbortError(error)) return this.state;
        // A create response can also be lost after the server made a reservation.
        // Without a returned job id, retrying create would be unsafe.
        return this.setError(null, error);
      }
    });
  }

  recoverExportJob(jobId: string): Promise<ExportControllerState> {
    if (this.activeRun) return this.activeRun;
    if (this.activeCancel) return this.activeCancel;
    const id = ++this.runId;
    this.setState({ operation: "recovering", attempt: 1, job: null, canDownload: false, downloadUrl: null });
    return this.startRun(id, async () => {
      try {
        const job = await this.request(id, (options) => this.client.getExportJob(jobId, options));
        if (!this.isCurrent(id)) return this.state;
        return this.drive(job, job.status === "ready" ? "continue" : "get", id);
      } catch (error) {
        if (!this.isCurrent(id) || isAbortError(error)) return this.state;
        if (!isRetryable(error)) return this.setError(null, error);
        return this.recoverInitialGet(jobId, error, id);
      }
    });
  }

  cancel(): Promise<ExportControllerState> {
    if (this.activeCancel) return this.activeCancel;
    const cancellation = this.performCancel().finally(() => {
      if (this.activeCancel === cancellation) this.activeCancel = null;
    });
    this.activeCancel = cancellation;
    return cancellation;
  }

  private async performCancel(): Promise<ExportControllerState> {
    const job = this.state.job;
    const id = ++this.runId;
    this.activeAbortController?.abort();
    this.activeAbortController = null;
    this.activeRun = null;

    if (!job) {
      return this.setError(null, new ExportJobApiError(
        "EXPORT_JOB_NOT_FOUND",
        409,
        "The export job is not available to cancel.",
      ));
    }

    this.setState(this.stateFor("canceling", job));
    try {
      const canceled = await this.request(id, (options) => this.client.cancelExportJob(job.id, options));
      return this.setServerTruthAfterCancel(canceled);
    } catch (error) {
      if (isAbortError(error)) return this.state;
      try {
        const current = await this.request(id, (options) => this.client.getExportJob(job.id, options));
        return this.setServerTruthAfterCancel(current, error);
      } catch (recoveryError) {
        return this.setError(job, recoveryError);
      }
    }
  }

  getDownloadUrl(): string | null {
    return this.state.downloadUrl;
  }

  private startRun(
    id: number,
    operation: () => Promise<ExportControllerState>,
  ): Promise<ExportControllerState> {
    const run = operation().finally(() => {
      if (this.runId === id) this.activeRun = null;
    });
    this.activeRun = run;
    return run;
  }

  private async recoverInitialGet(
    jobId: string,
    initialError: unknown,
    id: number,
  ): Promise<ExportControllerState> {
    let error = initialError;
    for (let attempt = 1; attempt <= this.retryDelaysMs.length; attempt += 1) {
      try {
        await this.waitForRetry(null, waitReason(error), attempt, id);
        const job = await this.request(id, (options) => this.client.getExportJob(jobId, options));
        if (!this.isCurrent(id)) return this.state;
        return this.drive(job, job.status === "ready" ? "continue" : "get", id);
      } catch (nextError) {
        if (!this.isCurrent(id) || isAbortError(nextError)) return this.state;
        if (!isRetryable(nextError)) return this.setError(null, nextError);
        error = nextError;
      }
    }
    return this.setError(null, error);
  }

  private async drive(
    initialJob: PublicExportJob,
    initialAction: NextAction,
    id: number,
  ): Promise<ExportControllerState> {
    let job = initialJob;
    let action = initialAction;
    let failures = 0;
    let runningPolls = 0;
    let pendingReason: ExportControllerWaitReason = "running";
    let runningRecoveryDeadline: number | null = initialJob.status === "running"
      ? this.now() + this.runningRecoveryWindowMs
      : null;

    const resetRunningRecoveryDeadline = () => {
      runningRecoveryDeadline = this.now() + this.runningRecoveryWindowMs;
    };

    const ensureRunningRecoveryDeadline = () => {
      if (runningRecoveryDeadline === null) resetRunningRecoveryDeadline();
    };

    const runningRecoveryExpired = () => (
      runningRecoveryDeadline !== null && this.now() >= runningRecoveryDeadline
    );

    const setRunningRecoveryError = () => this.setError(job, new ExportJobApiError(
      "EXPORT_JOB_BUSY",
      409,
      "The export is still busy after the recovery window. Please try again.",
    ));

    while (this.isCurrent(id)) {
      if (isTerminal(job)) return this.setSettled(job);

      if (action === "get") {
        const recoveringRunningJob = pendingReason === "busy" || pendingReason === "running";
        const attempt = recoveringRunningJob
          ? runningPolls + 1
          : Math.min(Math.max(1, failures), this.retryDelaysMs.length);
        try {
          await this.waitForRetry(
            job,
            pendingReason,
            attempt,
            id,
            recoveringRunningJob ? this.runningRecoveryPollIntervalMs : undefined,
          );
          this.setState({ ...this.stateFor("recovering", job), attempt });
          const current = await this.request(id, (options) => this.client.getExportJob(job.id, options));
          if (!this.isCurrent(id)) return this.state;

          const progressed = madeProgress(job, current);
          if (progressed) {
            failures = 0;
            resetRunningRecoveryDeadline();
          }
          job = current;
          if (isTerminal(job)) return this.setSettled(job);
          if (job.status === "ready") {
            action = "continue";
            runningPolls = 0;
            continue;
          }

          ensureRunningRecoveryDeadline();
          if (runningRecoveryExpired()) return setRunningRecoveryError();
          runningPolls += 1;
          pendingReason = "running";
          // The current backend keeps a released job in "running". After a
          // bounded low-frequency poll window, probe continue once; an active
          // lease still fails safely as EXPORT_JOB_BUSY.
          action = runningPolls >= this.maxRunningPolls ? "continue" : "get";
          continue;
        } catch (error) {
          if (!this.isCurrent(id) || isAbortError(error)) return this.state;
          if (isBusyError(error)) {
            ensureRunningRecoveryDeadline();
            if (runningRecoveryExpired()) return setRunningRecoveryError();
            pendingReason = "busy";
            runningPolls = 0;
            action = "get";
            continue;
          }
          if (!isRetryable(error) || failures >= this.retryDelaysMs.length) {
            return this.setError(job, error);
          }
          failures += 1;
          pendingReason = waitReason(error);
          action = "get";
          continue;
        }
      }

      this.setState(this.stateFor("continuing", job));
      try {
        const continued = await this.request(
          id,
          (options) => this.client.continueExportJob(job.id, options),
        );
        if (!this.isCurrent(id)) return this.state;
        const progressed = madeProgress(job, continued);
        failures = 0;
        if (progressed) resetRunningRecoveryDeadline();
        job = continued;
        runningPolls = 0;
        // A successful continue response is returned only after the backend has
        // finalized or released its lease, even when its public status remains running.
        action = "continue";
      } catch (error) {
        if (!this.isCurrent(id) || isAbortError(error)) return this.state;
        if (isBusyError(error)) {
          ensureRunningRecoveryDeadline();
          if (runningRecoveryExpired()) return setRunningRecoveryError();
          pendingReason = "busy";
          runningPolls = 0;
          action = "get";
          continue;
        }
        if (!isRetryable(error) || failures >= this.retryDelaysMs.length) {
          return this.setError(job, error);
        }
        failures += 1;
        pendingReason = waitReason(error);
        runningPolls = 0;
        // Never retry POST directly: GET server truth first because the lost
        // response may follow a successfully checkpointed batch.
        action = "get";
      }
    }

    return this.state;
  }

  private async waitForRetry(
    job: PublicExportJob | null,
    reason: ExportControllerWaitReason,
    attempt: number,
    id: number,
    delayOverrideMs?: number,
  ): Promise<void> {
    const delayMs = delayOverrideMs
      ?? this.retryDelaysMs[Math.min(attempt - 1, this.retryDelaysMs.length - 1)];
    this.setState({
      ...this.stateFor("waiting", job),
      waitReason: reason,
      delayMs,
      attempt,
    });
    const controller = new AbortController();
    this.activeAbortController = controller;
    try {
      await this.sleep(delayMs, controller.signal);
    } finally {
      if (this.activeAbortController === controller) this.activeAbortController = null;
    }
    if (!this.isCurrent(id)) throw new DOMException("The operation was aborted.", "AbortError");
  }

  private async request<T>(
    id: number,
    call: (options: ExportJobRequestOptions) => Promise<T>,
  ): Promise<T> {
    if (!this.isCurrent(id)) throw new DOMException("The operation was aborted.", "AbortError");
    const controller = new AbortController();
    this.activeAbortController = controller;
    try {
      return await call({ signal: controller.signal });
    } finally {
      if (this.activeAbortController === controller) this.activeAbortController = null;
    }
  }

  private setSettled(job: PublicExportJob): ExportControllerState {
    const next = this.stateFor("settled", job);
    this.setState(next);
    return next;
  }

  private setServerTruthAfterCancel(
    job: PublicExportJob,
    cancelError?: unknown,
  ): ExportControllerState {
    if (isTerminal(job)) return this.setSettled(job);
    return this.setError(job, cancelError ?? new ExportJobApiError(
      "EXPORT_FAILED",
      409,
      "The server did not confirm that the export was canceled.",
    ));
  }

  private setError(job: PublicExportJob | null, error: unknown): ExportControllerState {
    const next: ExportControllerState = {
      ...this.stateFor("error", job),
      error: failureFrom(error),
    };
    this.setState(next);
    return next;
  }

  private stateFor<T extends ExportControllerOperation>(
    operation: T,
    job: PublicExportJob | null,
  ): StateBase & { operation: T } {
    const canDownload = job ? getExportProgress(job).canDownload : false;
    return {
      operation,
      job,
      canDownload,
      downloadUrl: canDownload ? this.client.getExportDownloadUrl(job!.id) : null,
    };
  }

  private setState(state: ExportControllerState): ExportControllerState {
    this.state = state;
    for (const listener of this.listeners) listener(state);
    return state;
  }

  private isCurrent(id: number): boolean {
    return this.runId === id;
  }
}
