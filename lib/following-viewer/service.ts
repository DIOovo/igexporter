import "server-only";

import { randomUUID } from "node:crypto";

import type { BillingStore } from "@/lib/billing/store";
import { getServerConfig } from "@/lib/config";
import { fetchInstagramFollowingPage } from "@/lib/instagram/following-page";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { AppError } from "@/lib/socialcrawl/errors";
import { isProPlan } from "@/lib/pricing";
import { getFreeExportEnabled } from "@/lib/free-export";
import type {
  FollowingViewerCacheRun,
  FollowingViewerPublicResult,
  FollowingViewerStore,
} from "@/lib/following-viewer/types";

const PAGE_LIMIT = 50;
const PAGES_PER_REQUEST = 2;
const MAX_TOTAL_PAGES = 200;
const AUTHORIZATION_MAX_AGE_MS = 60 * 60 * 1_000;

type Dependencies = {
  store: FollowingViewerStore;
  billing: Pick<BillingStore, "getStatus">;
  now?: () => Date;
  fetchProfile?: typeof fetchInstagramProfile;
  fetchFollowingPage?: typeof fetchInstagramFollowingPage;
  getConfig?: typeof getServerConfig;
  freeExportEnabled?: () => Promise<boolean>;
};

function dateKey(now: Date) {
  return now.toISOString().slice(0, 10);
}

export class FollowingViewerService {
  constructor(private readonly dependencies: Dependencies) {}

  private now() {
    return this.dependencies.now?.() ?? new Date();
  }

  private async result(
    run: FollowingViewerCacheRun,
    subjectId: string,
    cacheHit: boolean,
    offset = 0,
    limit = PAGE_LIMIT,
  ): Promise<FollowingViewerPublicResult> {
    const [access, status] = await Promise.all([
      this.dependencies.store.getAccess(subjectId, run.id),
      this.dependencies.billing.getStatus(subjectId),
    ]);
    const rowsUnlocked = access?.rowsUnlocked ?? 0;
    const safeLimit = Math.max(1, Math.min(PAGE_LIMIT, limit));
    const safeOffset = Math.max(0, Math.min(offset, rowsUnlocked));
    const available = Math.max(0, rowsUnlocked - safeOffset);
    const rows = available > 0
      ? await this.dependencies.store.getRows(run.id, safeOffset, Math.min(safeLimit, available))
      : [];
    const nextOffset = safeOffset + rows.length < rowsUnlocked ? safeOffset + rows.length : null;
    const allowanceTarget = Math.min(run.profile.followingCount, rowsUnlocked + status.remainingRows);
    const providerComplete = run.status === "complete" || !run.hasMore || run.pagesFetched >= MAX_TOTAL_PAGES;
    return {
      profile: run.profile,
      rows,
      rowsUnlocked,
      availableCachedRows: run.uniqueRows,
      remainingRows: status.remainingRows,
      plan: status.plan,
      cacheHit,
      providerComplete,
      canLoadMore: nextOffset !== null || (!providerComplete && rowsUnlocked < allowanceTarget),
      nextOffset,
      csvAvailable: isProPlan(status.plan),
    };
  }

  async preflight(handle: string, subjectId: string) {
    const today = dateKey(this.now());
    let run = await this.dependencies.store.findTodayRun(handle, today);
    const cacheHit = run !== null;
    if (!run) {
      if (!await (this.dependencies.freeExportEnabled ?? getFreeExportEnabled)()) {
        const status = await this.dependencies.billing.getStatus(subjectId);
        if (status.remainingRows <= 0) throw new AppError("ALLOWANCE_EXHAUSTED", 403);
      }
      const config = (this.dependencies.getConfig ?? getServerConfig)();
      const response = await (this.dependencies.fetchProfile ?? fetchInstagramProfile)(
        handle,
        config.apiKey,
        config.maxPages,
      );
      if (response.profile.isPrivate) throw new AppError("PRIVATE_ACCOUNT", 403);
      if (response.profile.followingCount === undefined) {
        throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);
      }
      run = await this.dependencies.store.createRun({
        handle,
        cacheDate: today,
        profile: {
          username: response.profile.username,
          ...(response.profile.displayName ? { displayName: response.profile.displayName } : {}),
          ...(response.profile.avatarUrl ? { avatarUrl: response.profile.avatarUrl } : {}),
          followingCount: response.profile.followingCount,
        },
      });
    }
    await this.dependencies.store.authorize(subjectId, run.id);
    const result = await this.result(run, subjectId, cacheHit);
    return { ...result, rows: [], nextOffset: null };
  }

  async start(handle: string, subjectId: string) {
    const run = await this.dependencies.store.findTodayRun(handle, dateKey(this.now()));
    if (!run) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    const access = await this.dependencies.store.getAccess(subjectId, run.id);
    const verifiedAt = access?.verifiedAt ? Date.parse(access.verifiedAt) : Number.NaN;
    if (!Number.isFinite(verifiedAt) || this.now().getTime() - verifiedAt > AUTHORIZATION_MAX_AGE_MS) {
      throw new AppError("BOT_VERIFICATION_REQUIRED", 403);
    }

    const status = await this.dependencies.billing.getStatus(subjectId);
    const currentUnlocked = access?.rowsUnlocked ?? 0;
    if (status.remainingRows <= 0 && currentUnlocked === 0) {
      throw new AppError("ALLOWANCE_EXHAUSTED", 403);
    }
    const targetRows = Math.min(
      run.profile.followingCount,
      currentUnlocked + status.remainingRows,
    );
    let current = run;
    let pageFailure: unknown;

    if (current.uniqueRows < targetRows && current.hasMore && current.pagesFetched < MAX_TOTAL_PAGES) {
      const leaseToken = randomUUID();
      const claimed = await this.dependencies.store.claim(current.id, leaseToken);
      if (!claimed) throw new AppError("EXPORT_JOB_BUSY", 409, { retryAfter: 3 });
      try {
        const config = (this.dependencies.getConfig ?? getServerConfig)();
        for (let page = 0; page < PAGES_PER_REQUEST; page += 1) {
          if (!current.hasMore || current.uniqueRows >= targetRows || current.pagesFetched >= MAX_TOTAL_PAGES) break;
          const response = await (this.dependencies.fetchFollowingPage ?? fetchInstagramFollowingPage)({
            handle,
            ...(current.nextCursor ? { cursor: current.nextCursor } : {}),
            apiKey: config.apiKey,
            deadline: Date.now() + 40_000,
          });
          current = await this.dependencies.store.appendPage({
            runId: current.id,
            leaseToken,
            rows: response.following.map((row) => ({
              username: row.username,
              ...(row.fullName ? { fullName: row.fullName } : {}),
              ...(row.verified !== undefined ? { isVerified: row.verified } : {}),
              ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
              profileUrl: row.profileUrl ?? `https://www.instagram.com/${encodeURIComponent(row.username)}/`,
            })),
            nextCursor: response.nextCursor,
            hasMore: response.hasMore,
            creditsUsed: response.creditsUsed,
          });
        }
      } catch (error) {
        pageFailure = error;
      } finally {
        await this.dependencies.store.release(current.id, leaseToken);
      }
    }

    const unlockedTarget = Math.min(targetRows, current.uniqueRows);
    if (unlockedTarget > currentUnlocked) {
      await this.dependencies.store.unlock({ subjectId, runId: current.id, targetRows: unlockedTarget });
    }
    if (pageFailure) throw pageFailure;
    return this.result(current, subjectId, true);
  }

  async read(handle: string, subjectId: string, offset: number, limit: number) {
    const run = await this.dependencies.store.findTodayRun(handle, dateKey(this.now()));
    if (!run) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    const access = await this.dependencies.store.getAccess(subjectId, run.id);
    if (!access) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    return this.result(run, subjectId, true, offset, limit);
  }

  async csvRows(handle: string, subjectId: string) {
    const run = await this.dependencies.store.findTodayRun(handle, dateKey(this.now()));
    if (!run) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    const [access, status] = await Promise.all([
      this.dependencies.store.getAccess(subjectId, run.id),
      this.dependencies.billing.getStatus(subjectId),
    ]);
    if (!access) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    if (!isProPlan(status.plan)) throw new AppError("UPGRADE_REQUIRED", 403);
    const rows = [];
    for (let offset = 0; offset < access.rowsUnlocked; offset += 500) {
      rows.push(...await this.dependencies.store.getRows(run.id, offset, Math.min(500, access.rowsUnlocked - offset)));
    }
    return rows;
  }
}
