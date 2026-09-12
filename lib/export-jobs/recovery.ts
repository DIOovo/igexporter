type JobStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const ACTIVE_EXPORT_JOB_KEY = "igexporter:active-export-job:v1";

const JOB_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidJobId(value: string): boolean {
  return JOB_ID_PATTERN.test(value);
}

/** Reads the persisted active job id from browser storage, or null when absent
 *  or invalid. Only a browser-safe opaque job id is ever stored — never a
 *  cursor, billing/usage identifier, lease token, Turnstile token, or rows. */
export function loadActiveJobId(storage: JobStorage): string | null {
  try {
    const value = storage.getItem(ACTIVE_EXPORT_JOB_KEY);
    if (typeof value !== "string") return null;
    const jobId = value.trim();
    return isValidJobId(jobId) ? jobId : null;
  } catch {
    return null;
  }
}

export function saveActiveJobId(storage: JobStorage, jobId: string): void {
  if (!isValidJobId(jobId)) return;
  try {
    storage.setItem(ACTIVE_EXPORT_JOB_KEY, jobId);
  } catch {
    // Storage is best-effort; a failure must never break the export.
  }
}

export function clearActiveJobId(storage: JobStorage): void {
  try {
    storage.removeItem(ACTIVE_EXPORT_JOB_KEY);
  } catch {
    // Best-effort.
  }
}