import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFreeExportEnabled } from "@/lib/free-export";
import { GET } from "@/app/api/site-features/route";

const mocks = vi.hoisted(() => ({ result: vi.fn(), create: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.create }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://fixture.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture-only");
  vi.stubEnv("NEXT_PHASE", "phase-production-server");
  mocks.create.mockReturnValue({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.result }) }) }) });
});
afterEach(() => vi.unstubAllEnvs());

describe("server-controlled Free configuration", () => {
  it.each([true, false])("reads enabled=%s without a redeploy", async (enabled) => {
    mocks.result.mockResolvedValue({ data: { enabled }, error: null });
    expect(await getFreeExportEnabled()).toBe(enabled);
    const response = await GET();
    expect(await response.json()).toEqual({ freeExportEnabled: enabled, freeTrackingEnabled: enabled });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });
  it.each([
    { data: null, error: null },
    { data: { enabled: "true" }, error: null },
    { data: { enabled: true }, error: { message: "unavailable" } },
  ])("fails closed for missing, invalid or unreadable state", async (result) => {
    mocks.result.mockResolvedValue(result);
    expect(await getFreeExportEnabled()).toBe(false);
  });
  it("fails closed on timeout/network error", async () => {
    mocks.result.mockRejectedValue(new Error("timeout"));
    expect(await getFreeExportEnabled()).toBe(false);
  });
  it("builds never read production storage", async () => {
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    expect(await getFreeExportEnabled()).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
