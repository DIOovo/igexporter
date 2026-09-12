import { describe, expect, it } from "vitest";

import {
  ACTIVE_EXPORT_JOB_KEY,
  clearActiveJobId,
  loadActiveJobId,
  saveActiveJobId,
} from "@/lib/export-jobs/recovery";

const JOB_ID = "00000000-0000-4000-8000-000000000001";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    snapshot: () => Object.fromEntries(map),
  };
}

describe("active export job recovery storage", () => {
  it("uses the versioned browser-safe key", () => {
    expect(ACTIVE_EXPORT_JOB_KEY).toBe("igexporter:active-export-job:v1");
  });

  it("round-trips a valid job id", () => {
    const storage = memoryStorage();
    saveActiveJobId(storage, JOB_ID);

    expect(loadActiveJobId(storage)).toBe(JOB_ID);
  });

  it("returns null when nothing is stored", () => {
    expect(loadActiveJobId(memoryStorage())).toBeNull();
  });

  it("rejects and does not persist invalid job ids", () => {
    const storage = memoryStorage();

    saveActiveJobId(storage, "not-a-uuid");
    expect(loadActiveJobId(storage)).toBeNull();

    saveActiveJobId(storage, "cursor-value");
    expect(loadActiveJobId(storage)).toBeNull();
  });

  it("clears the stored job id", () => {
    const storage = memoryStorage({ [ACTIVE_EXPORT_JOB_KEY]: JOB_ID });

    clearActiveJobId(storage);

    expect(loadActiveJobId(storage)).toBeNull();
  });

  it("stores only the opaque job id, never internal fields", () => {
    const storage = memoryStorage();
    saveActiveJobId(storage, JOB_ID);

    const stored = storage.snapshot();
    expect(stored[ACTIVE_EXPORT_JOB_KEY]).toBe(JOB_ID);
    expect(JSON.stringify(stored)).not.toMatch(/cursor|billingSubjectId|usageId|leaseToken|turnstile|socialcrawl/i);
  });
});