import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as runCron } from "@/app/api/internal/weekly-tracking/route";
import { POST as enable } from "@/app/api/tracking/weekly/route";
import { runWeeklyTrackingCheck } from "@/lib/unfollower-tracker/weekly";

vi.mock("@/lib/unfollower-tracker/weekly", () => ({ runWeeklyTrackingCheck: vi.fn(async () => "idle") }));

const origin = "https://igfollowerexporter.test";
const cronUrl = origin + "/api/internal/weekly-tracking";

describe("weekly Tracking request authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WEEKLY_TRACKING_ENABLED", "true");
    vi.stubEnv("WEEKLY_TRACKING_CRON_SECRET", "test-cron-secret");
    vi.stubEnv("BILLING_IDENTITY_HMAC_SECRET", "test-identity-secret");
    vi.stubEnv("RESEND_API_KEY", "test-mail-key");
    vi.stubEnv("WEEKLY_TRACKING_FROM_EMAIL", "alerts@example.test");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("rejects missing and invalid cron auth before running the worker", async () => {
    expect((await runCron(new Request(cronUrl, { method: "POST" }))).status).toBe(401);
    expect((await runCron(new Request(cronUrl, {
      method: "POST", headers: { Authorization: "Bearer incorrect" },
    }))).status).toBe(401);
    expect(runWeeklyTrackingCheck).not.toHaveBeenCalled();
  });

  it("can run with the cron secret and remains disabled when the pilot is off", async () => {
    const request = () => new Request(cronUrl, {
      method: "POST", headers: { Authorization: "Bearer test-cron-secret" },
    });
    expect((await runCron(request())).status).toBe(200);
    vi.stubEnv("WEEKLY_TRACKING_ENABLED", "");
    expect((await runCron(request())).status).toBe(404);
    expect(runWeeklyTrackingCheck).toHaveBeenCalledOnce();
  });

  it("rejects cross-origin and anonymous enrollments", async () => {
    const request = (requestOrigin: string) => new Request(origin + "/api/tracking/weekly", {
      method: "POST",
      headers: { Origin: requestOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ snapshotId: "22222222-2222-4222-8222-222222222222" }),
    });
    expect((await enable(request("https://other.example"))).status).toBe(403);
    expect((await enable(request(origin))).status).toBe(403);
  });

  it("recognizes the public request origin when Next supplies an internal URL", async () => {
    const response = await enable(new Request("http://internal:3000/api/tracking/weekly", {
      method: "POST",
      headers: {
        Host: "igfollowerexporter.test",
        Origin: origin,
        "X-Forwarded-Proto": "https",
        "Content-Type": "application/json",
      },
      body: "{}",
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "A valid follower snapshot is required." });
  });
});
