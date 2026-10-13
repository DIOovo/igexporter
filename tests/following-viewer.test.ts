import { describe, expect, it, vi } from "vitest";

import { generateFollowingViewerCsv } from "@/lib/following-viewer/csv";
import { followingViewerFaqItems, followingViewerStructuredData } from "@/lib/following-viewer/faq";
import { FollowingViewerService } from "@/lib/following-viewer/service";
import type { FollowingViewerAccess, FollowingViewerCacheRun, FollowingViewerProfile, FollowingViewerRow, FollowingViewerStore } from "@/lib/following-viewer/types";
import { fetchInstagramFollowingPage } from "@/lib/instagram/following-page";
import { AppError } from "@/lib/socialcrawl/errors";
import type { BillingPlan, BillingStatus } from "@/lib/billing/types";
import type { SocialCrawlEnvelope } from "@/types/socialcrawl";

function providerPage(names: string[], hasMore = false, nextCursor?: string): SocialCrawlEnvelope {
  return {
    success: true,
    data: { items: names.map((username) => ({ author: { username, display_name: username.toUpperCase() } })) },
    credits_used: 5,
    pagination: { has_more: hasMore, next_cursor: nextCursor, page_size: names.length || 50 },
  };
}

function rows(start: number, count: number): FollowingViewerRow[] {
  return Array.from({ length: count }, (_, index) => {
    const username = `user_${start + index}`;
    return { username, fullName: username, profileUrl: `https://www.instagram.com/${username}/` };
  });
}

class MemoryFollowingStore implements FollowingViewerStore {
  runs: FollowingViewerCacheRun[] = [];
  rowMap = new Map<string, FollowingViewerRow[]>();
  access = new Map<string, FollowingViewerAccess>();
  lease = new Set<string>();
  unlockDeltas: number[] = [];
  claims = 0;
  appendCalls = 0;
  balance = new Map<string, number>();

  key(subject: string, run: string) { return `${subject}:${run}`; }
  async findTodayRun(handle: string, cacheDate: string) { return this.runs.find((run) => run.handle === handle && run.cacheDate === cacheDate) ?? null; }
  async createRun(input: { handle: string; cacheDate: string; profile: FollowingViewerProfile }) {
    const existing = await this.findTodayRun(input.handle, input.cacheDate);
    if (existing) return existing;
    const run: FollowingViewerCacheRun = { id: `run-${this.runs.length + 1}`, handle: input.handle, cacheDate: input.cacheDate, profile: input.profile, status: "active", hasMore: true, uniqueRows: 0, pagesFetched: 0, creditsUsed: 0 };
    this.runs.push(run); this.rowMap.set(run.id, []); return run;
  }
  async getRun(id: string) { return this.runs.find((run) => run.id === id) ?? null; }
  async authorize(subject: string, run: string) { const value = this.access.get(this.key(subject, run)) ?? { rowsUnlocked: 0 }; const next = { ...value, verifiedAt: "2026-09-19T01:00:00.000Z" }; this.access.set(this.key(subject, run), next); return next; }
  async getAccess(subject: string, run: string) { return this.access.get(this.key(subject, run)) ?? null; }
  async claim(run: string) { this.claims += 1; if (this.lease.has(run)) return false; this.lease.add(run); return true; }
  async appendPage(input: { runId: string; rows: FollowingViewerRow[]; nextCursor?: string; hasMore: boolean; creditsUsed: number }) {
    this.appendCalls += 1;
    const run = (await this.getRun(input.runId))!;
    const current = this.rowMap.get(run.id)!;
    const known = new Set(current.map((row) => row.username.toLowerCase()));
    current.push(...input.rows.filter((row) => !known.has(row.username.toLowerCase()) && known.add(row.username.toLowerCase())));
    Object.assign(run, { uniqueRows: current.length, pagesFetched: run.pagesFetched + 1, creditsUsed: run.creditsUsed + input.creditsUsed, nextCursor: input.nextCursor, hasMore: input.hasMore, status: input.hasMore ? "active" : "complete" });
    return run;
  }
  async release(run: string) { this.lease.delete(run); }
  async unlock(input: { subjectId: string; runId: string; targetRows: number }) {
    const key = this.key(input.subjectId, input.runId);
    const access = this.access.get(key)!;
    const delta = Math.max(0, input.targetRows - access.rowsUnlocked);
    if ((this.balance.get(input.subjectId) ?? 0) < delta) throw new Error("ALLOWANCE_EXHAUSTED");
    this.balance.set(input.subjectId, (this.balance.get(input.subjectId) ?? 0) - delta);
    access.rowsUnlocked += delta; this.unlockDeltas.push(delta); return access;
  }
  async getRows(run: string, offset: number, limit: number) { return (this.rowMap.get(run) ?? []).slice(offset, offset + limit); }
}

function profile(handle: string, followingCount = 500, isPrivate = false) {
  return { profile: { handle, username: handle, followersCount: 1, followingCount, isPrivate }, estimate: { estimatedPages: 1, estimatedFollowersCredits: 5, estimatedTotalCredits: 6, estimatedPageSize: 50, estimateIsCapped: false, maxPages: 100 } };
}

function harness(options: { balance?: number; plan?: BillingPlan; pages?: FollowingViewerRow[][]; private?: boolean; followingCount?: number; freeEnabled?: boolean } = {}) {
  const store = new MemoryFollowingStore();
  store.balance.set("subject-a", options.balance ?? 100);
  store.balance.set("subject-b", options.balance ?? 100);
  let pageIndex = 0;
  const fetchProfile = vi.fn(async (handle: unknown) => profile(String(handle), options.followingCount ?? 500, options.private));
  const fetchFollowingPage = vi.fn(async ({ cursor }: { cursor?: string }) => {
    const page = options.pages?.[pageIndex] ?? rows(pageIndex * 50, 50);
    pageIndex += 1;
    return { following: page.map((row) => ({ username: row.username, fullName: row.fullName, verified: row.isVerified, profileUrl: row.profileUrl })), hasMore: pageIndex < (options.pages?.length ?? 2), nextCursor: pageIndex < (options.pages?.length ?? 2) ? `cursor-${pageIndex}` : undefined, pageSize: page.length, creditsUsed: 5, cursor };
  });
  const billing = { getStatus: vi.fn(async (subject: string): Promise<BillingStatus> => ({ plan: options.plan ?? "free", subscriptionStatus: null, subscriptionProductKey: null, remainingRows: store.balance.get(subject) ?? 0, totalRows: options.plan ? (options.balance ?? 100) : 500, billingPeriodEnd: null, paymentConfirmed: false, paymentProcessing: false })) };
  const service = new FollowingViewerService({ store, billing, freeExportEnabled: async () => options.freeEnabled ?? true, now: () => new Date("2026-09-19T01:01:00.000Z"), fetchProfile, fetchFollowingPage, getConfig: () => ({ apiKey: "test", maxPages: 100 }) });
  return { store, service, fetchProfile, fetchFollowingPage, billing };
}

describe("Following provider page", () => {
  it("uses coverage full on page one", async () => {
    const request = vi.fn(async (path: string) => { expect(path).toBe("/instagram/following?handle=demo&coverage=full"); return providerPage(["one"]); });
    await fetchInstagramFollowingPage({ handle: "demo", deadline: 1, fetchPage: request });
  });
  it("keeps the opaque cursor server-side and URL encoded", async () => {
    const request = vi.fn(async (path: string) => { expect(path).toContain("cursor=opaque%2Bvalue%3D"); return providerPage(["two"]); });
    await fetchInstagramFollowingPage({ handle: "demo", cursor: "opaque+value=", deadline: 1, fetchPage: request });
  });
  it("reads the real page size", async () => {
    const result = await fetchInstagramFollowingPage({ handle: "demo", deadline: 1, fetchPage: async () => providerPage(Array.from({ length: 45 }, (_, i) => `u${i}`)) });
    expect(result.pageSize).toBe(45);
  });
  it("fails when more pages have no cursor", async () => {
    await expect(fetchInstagramFollowingPage({ handle: "demo", deadline: 1, fetchPage: async () => providerPage(["one"], true) })).rejects.toBeInstanceOf(AppError);
  });
});

describe("Following Viewer state and billing", () => {
  it("OFF with no entitlement stops profile and following requests before the provider", async () => {
    const h = harness({ freeEnabled: false, balance: 0 });
    await expect(h.service.preflight("demo", "subject-a")).rejects.toMatchObject({ code: "ALLOWANCE_EXHAUSTED" });
    expect(h.fetchProfile).not.toHaveBeenCalled();
    expect(h.fetchFollowingPage).not.toHaveBeenCalled();
  });
  it.each(["free", "starter", "pro_49"] as const)("OFF preserves existing %s allowance and cached reads", async (plan) => {
    const h = harness({ freeEnabled: false, balance: 100, plan });
    await h.service.preflight("demo", "subject-a");
    expect((await h.service.start("demo", "subject-a")).rowsUnlocked).toBe(100);
    expect((await h.service.read("demo", "subject-a", 0, 50)).rows).toHaveLength(50);
    const calls = h.fetchProfile.mock.calls.length;
    await h.service.preflight("demo", "subject-a");
    expect(h.fetchProfile).toHaveBeenCalledTimes(calls);
  });
  it("OFF shared cache never unlocks rows for an unentitled visitor", async () => {
    const h = harness({ freeEnabled: false, balance: 100 });
    await h.service.preflight("demo", "subject-a");
    await h.service.start("demo", "subject-a");
    h.store.balance.set("subject-b", 0);
    const cached = await h.service.preflight("demo", "subject-b");
    expect(cached.rows).toEqual([]);
    expect(cached.rowsUnlocked).toBe(0);
    const calls = h.fetchFollowingPage.mock.calls.length;
    await expect(h.service.start("demo", "subject-b")).rejects.toMatchObject({ code: "ALLOWANCE_EXHAUSTED" });
    expect(h.fetchFollowingPage).toHaveBeenCalledTimes(calls);
  });
  it("does not charge during profile preflight", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); expect(h.store.unlockDeltas).toEqual([]); });
  it("gives a new Free subject at most 500 shared rows", async () => {
    const pages = Array.from({ length: 10 }, (_, page) => rows(page * 50, 50));
    const h = harness({ balance: 500, followingCount: 500, pages });
    await h.service.preflight("demo", "subject-a");
    let result = await h.service.start("demo", "subject-a");
    for (let batch = 0; result.rowsUnlocked < 500 && batch < 10; batch += 1) {
      result = await h.service.start("demo", "subject-a");
    }
    expect(result.rowsUnlocked).toBe(500);
    expect(h.store.unlockDeltas.reduce((sum, delta) => sum + delta, 0)).toBe(500);
  });
  it("does not create another free allowance after the site balance is used", async () => { const h = harness({ balance: 0 }); await h.service.preflight("demo", "subject-a"); await expect(h.service.start("demo", "subject-a")).rejects.toMatchObject({ code: "ALLOWANCE_EXHAUSTED" }); expect(h.fetchFollowingPage).not.toHaveBeenCalled(); expect(h.store.unlockDeltas).toEqual([]); });
  it("does not charge a repeated daily visit", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); await h.service.start("demo", "subject-a"); expect(h.store.unlockDeltas).toEqual([100]); });
  it.each([
    ["starter" as const, 3_000, 50],
    ["scale" as const, 8_000, 50],
    ["subscription" as const, 8_000, 45],
  ])("supports the %s row allowance without a second grant", async (plan, allowance, pageSize) => {
    const pages = Array.from({ length: Math.ceil(allowance / pageSize) }, (_, page) => rows(page * pageSize, Math.min(pageSize, allowance - page * pageSize)));
    const h = harness({ plan, balance: allowance, followingCount: allowance, pages });
    await h.service.preflight("demo", "subject-a");
    let result = await h.service.start("demo", "subject-a");
    while (result.rowsUnlocked < allowance) result = await h.service.start("demo", "subject-a");
    expect(result.rowsUnlocked).toBe(allowance);
    expect(h.store.unlockDeltas.reduce((sum, value) => sum + value, 0)).toBe(allowance);
    expect(h.fetchProfile).toHaveBeenCalledTimes(1);
  });
  it("shares one daily cache across visitors", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); const second = await h.service.preflight("demo", "subject-b"); expect(second.cacheHit).toBe(true); expect(h.fetchProfile).toHaveBeenCalledTimes(1); });
  it("reuses cached rows without a second provider call", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); await h.service.preflight("demo", "subject-b"); await h.service.start("demo", "subject-b"); expect(h.fetchFollowingPage).toHaveBeenCalledTimes(2); });
  it("unlocks only the delta after an allowance increase", async () => { const h = harness({ balance: 100, pages: [rows(0, 50), rows(50, 50), rows(100, 50), rows(150, 50)] }); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); h.store.balance.set("subject-a", 100); await h.service.start("demo", "subject-a"); expect(h.store.unlockDeltas).toEqual([100, 100]); });
  it("keeps cursor continuity across page checkpoints", async () => { const h = harness({ balance: 150, pages: [rows(0, 50), rows(50, 50), rows(100, 50)] }); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); await h.service.start("demo", "subject-a"); expect(h.fetchFollowingPage.mock.calls.map((call) => call[0].cursor)).toEqual([undefined, "cursor-1", "cursor-2"]); });
  it("counts duplicate usernames once", async () => { const h = harness({ balance: 100, pages: [rows(0, 50), [...rows(0, 10), ...rows(50, 40)]] }); await h.service.preflight("demo", "subject-a"); const result = await h.service.start("demo", "subject-a"); expect(result.availableCachedRows).toBe(90); expect(h.store.unlockDeltas).toEqual([90]); });
  it("does not charge when provider retrieval fails", async () => { const h = harness(); h.fetchFollowingPage.mockRejectedValueOnce(new Error("network")); await h.service.preflight("demo", "subject-a"); await expect(h.service.start("demo", "subject-a")).rejects.toThrow("network"); expect(h.store.unlockDeltas).toEqual([]); });
  it("settles only a successful checkpoint when the next page times out", async () => { const h = harness({ balance: 100 }); h.fetchFollowingPage.mockResolvedValueOnce({ following: rows(0, 50).map((row) => ({ username: row.username, fullName: row.fullName, verified: undefined, profileUrl: row.profileUrl })), hasMore: true, nextCursor: "saved-cursor", pageSize: 50, creditsUsed: 5, cursor: undefined }).mockRejectedValueOnce(new Error("timeout")); await h.service.preflight("demo", "subject-a"); await expect(h.service.start("demo", "subject-a")).rejects.toThrow("timeout"); expect(h.store.runs[0].uniqueRows).toBe(50); expect(h.store.unlockDeltas).toEqual([50]); });
  it("rejects a private profile before cache creation", async () => { const h = harness({ private: true }); await expect(h.service.preflight("demo", "subject-a")).rejects.toMatchObject({ code: "PRIVATE_ACCOUNT" }); expect(h.store.runs).toHaveLength(0); });
  it("requires recent bot verification before provider retrieval", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); h.store.access.get("subject-a:run-1")!.verifiedAt = "2026-09-18T00:00:00.000Z"; await expect(h.service.start("demo", "subject-a")).rejects.toMatchObject({ code: "BOT_VERIFICATION_REQUIRED" }); expect(h.fetchFollowingPage).not.toHaveBeenCalled(); });
  it("returns only rows unlocked for that subject", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); h.store.access.set("subject-b:run-1", { rowsUnlocked: 10, verifiedAt: "2026-09-19T01:00:00.000Z" }); const result = await h.service.read("demo", "subject-b", 0, 50); expect(result.rows).toHaveLength(10); });
  it("allows CSV only for Pro", async () => { const h = harness({ plan: "subscription" }); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); await expect(h.service.csvRows("demo", "subject-a")).resolves.toHaveLength(100); });
  it("allows CSV for the new Pro plan", async () => { const h = harness({ plan: "pro_49" }); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); await expect(h.service.csvRows("demo", "subject-a")).resolves.toHaveLength(100); });
  it("blocks CSV for non-Pro plans", async () => { const h = harness({ plan: "starter" }); await h.service.preflight("demo", "subject-a"); await h.service.start("demo", "subject-a"); await expect(h.service.csvRows("demo", "subject-a")).rejects.toMatchObject({ code: "UPGRADE_REQUIRED" }); });
  it("lets only one concurrent request claim a cache run", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); h.store.lease.add("run-1"); await expect(h.service.start("demo", "subject-a")).rejects.toMatchObject({ code: "EXPORT_JOB_BUSY" }); expect(h.fetchFollowingPage).not.toHaveBeenCalled(); });
  it("isolates a fresh UTC day", async () => { const h = harness(); await h.service.preflight("demo", "subject-a"); const next = new FollowingViewerService({ store: h.store, billing: h.billing, now: () => new Date("2026-09-20T00:01:00Z"), fetchProfile: h.fetchProfile, fetchFollowingPage: h.fetchFollowingPage, getConfig: () => ({ apiKey: "test", maxPages: 100 }) }); await next.preflight("demo", "subject-a"); expect(h.store.runs).toHaveLength(2); });
});

describe("Following Viewer presentation contracts", () => {
  it("protects CSV cells from spreadsheet formulas", () => { expect(generateFollowingViewerCsv([{ username: "=cmd", profileUrl: "https://example.com" }])).toContain("'=cmd"); });
  it("creates exactly one FAQ schema from the visible FAQ source", () => { const schemas = followingViewerStructuredData.filter((item) => item["@type"] === "FAQPage"); expect(schemas).toHaveLength(1); expect(followingViewerFaqItems).toHaveLength(8); expect(schemas[0]).toMatchObject({ mainEntity: expect.arrayContaining([expect.objectContaining({ name: followingViewerFaqItems[0].question })]) }); });
});
