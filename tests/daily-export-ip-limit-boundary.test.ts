import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { FREE_EXPORT_JOBS_PER_IP_PER_DAY } from "@/lib/export-jobs/constants";

async function source(path: string): Promise<string> {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

describe("daily export IP limit route boundary", () => {
  it("defines one shared application limit of three jobs", () => {
    expect(FREE_EXPORT_JOBS_PER_IP_PER_DAY).toBe(3);
  });

  it("applies IP hashing only to new job creation", async () => {
    const [createRoute, continueRoute, downloadRoute, jobRoute] = await Promise.all([
      source("app/api/instagram/export-jobs/route.ts"),
      source("app/api/instagram/export-jobs/[jobId]/continue/route.ts"),
      source("app/api/instagram/export-jobs/[jobId]/download/route.ts"),
      source("app/api/instagram/export-jobs/[jobId]/route.ts"),
    ]);

    expect(createRoute).toContain("resolveExportClientIp(request)");
    expect(createRoute).toContain("hashExportClientIp");
    for (const existingJobRoute of [continueRoute, downloadRoute, jobRoute]) {
      expect(existingJobRoute).not.toMatch(/resolveExportClientIp|hashExportClientIp|daily_export_ip_usage/);
    }
  });
});
