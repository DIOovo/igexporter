import { reportEvent, eventId, subjectId as analyticsSubjectId } from "@/lib/pvuv/server";
import "server-only";

import {
  EXPORT_JOB_BATCH_TIME_BUDGET_MS,
  EXPORT_JOB_PAGES_PER_BATCH,
  getServerConfig,
} from "@/lib/config";
import {
  FollowerPaginationIntegrityError,
  fetchInstagramFollowerPage,
  type FetchInstagramFollowerPageOptions,
} from "@/lib/instagram/follower-page";
import { AppError } from "@/lib/socialcrawl/errors";
import {
  getUnfollowerTrackerStore,
  UnfollowerSnapshotLeaseConflictError,
  type UnfollowerTrackerStore,
} from "@/lib/unfollower-tracker/store";
import type {
  InternalUnfollowerSnapshot,
  PublicUnfollowerSnapshot,
  UnfollowerMember,
  UnfollowerResultRow,
  UnfollowerUiState,
} from "@/lib/unfollower-tracker/types";

const REFRESH_WINDOW_MS = 24 * 60 * 60 * 1000;

type FetchFollowerPage = (
  options: FetchInstagramFollowerPageOptions,
) => ReturnType<typeof fetchInstagramFollowerPage>;

interface Dependencies {
  store: UnfollowerTrackerStore;
  fetchFollowerPage: FetchFollowerPage;
  getApiKey: () => string;
  now: () => number;
  pagesPerBatch: number;
  batchTimeBudgetMs: number;
}

function assertSnapshotId(snapshotId: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(snapshotId)) {
    throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
  }
}

function isActive(snapshot: InternalUnfollowerSnapshot): boolean {
  return snapshot.status === "ready" || snapshot.status === "running";
}

function terminalDecision(snapshot: InternalUnfollowerSnapshot): {
  status: "complete" | "incomplete";
  reason: string;
} | null {
  if (snapshot.quotaRowsSkipped > 0) {
    return { status: "incomplete", reason: "quota_rows_skipped" };
  }
  if (!snapshot.hasMore) {
    return snapshot.uniqueRows >= snapshot.profileFollowerCount
      ? { status: "complete", reason: "complete" }
      : { status: "incomplete", reason: "coverage_shortfall" };
  }
  if (snapshot.uniqueRows >= snapshot.reservedRows) {
    return { status: "incomplete", reason: "allowance_limit" };
  }
  if (snapshot.pagesFetched >= snapshot.maxTotalPages) {
    return { status: "incomplete", reason: "max_pages" };
  }
  return null;
}

function diffRows(previous: UnfollowerMember[], current: UnfollowerMember[], capturedAt: string): UnfollowerResultRow[] {
  const currentIds = new Set(current.map((member) => member.instagramUserId));
  return previous
    .filter((member) => !currentIds.has(member.instagramUserId))
    .map((member) => ({
      instagramUserId: member.instagramUserId,
      username: member.username,
      fullName: member.fullName ?? null,
      verified: member.verified ?? null,
      profileUrl: member.profileUrl ?? null,
      avatarUrl: member.avatarUrl ?? null,
      previouslySeen: capturedAt,
      currentStatus: "No longer in follower snapshot" as const,
    }));
}

function uiState(
  snapshot: InternalUnfollowerSnapshot,
  hasPrevious: boolean,
  reused: boolean,
  authorized: boolean,
): UnfollowerUiState {
  if (snapshot.status === "incomplete") return "INCOMPLETE";
  if (snapshot.status === "failed") return "FAILED";
  if (snapshot.status === "complete") {
    if (hasPrevious && !authorized) return "ACCESS_REQUIRED";
    if (!hasPrevious) return reused ? "TOO_SOON" : "BASELINE_READY";
    return "RESULT_READY";
  }
  return hasPrevious ? "CHECKING" : "BASELINE_CREATING";
}

export class UnfollowerTrackerService {
  constructor(private readonly dependencies: Dependencies) {}

  async getSnapshot(snapshotId: string): Promise<InternalUnfollowerSnapshot> {
    assertSnapshotId(snapshotId);
    const snapshot = await this.dependencies.store.get(snapshotId);
    if (!snapshot) throw new AppError("EXPORT_JOB_NOT_FOUND", 404);
    return snapshot;
  }

  async cleanupExpired(): Promise<number> {
    return this.dependencies.store.cleanupExpired(10);
  }

  async continueSnapshot(snapshotId: string, subjectId: string): Promise<InternalUnfollowerSnapshot> {
    await this.cleanupExpired();
    let snapshot = await this.getSnapshot(snapshotId);
    const access = await this.dependencies.store.access(snapshotId, subjectId);
    if (access !== "pending") throw new AppError("UNFOLLOWER_ACCESS_DENIED", 403);
    if (!isActive(snapshot)) return snapshot;
    const beforeClaim = terminalDecision(snapshot);
    if (beforeClaim) {
      return this.dependencies.store.finalize(snapshot.id, beforeClaim.status, beforeClaim.reason);
    }

    let leaseToken: string;
    try {
      const claim = await this.dependencies.store.claim(snapshot.id);
      snapshot = claim.snapshot;
      leaseToken = claim.leaseToken;
    } catch (error) {
      if (error instanceof UnfollowerSnapshotLeaseConflictError) {
        throw new AppError("EXPORT_JOB_BUSY", 409, { cause: error });
      }
      throw error;
    }

    let leaseHeld = true;
    const release = async () => {
      if (!leaseHeld) return;
      leaseHeld = false;
      try { await this.dependencies.store.release(snapshot.id, leaseToken); } catch { /* lease expiry is the fallback */ }
    };

    try {
      const apiKey = this.dependencies.getApiKey();
      const deadline = this.dependencies.now() + this.dependencies.batchTimeBudgetMs;
      for (let index = 0; index < this.dependencies.pagesPerBatch; index += 1) {
        if (this.dependencies.now() >= deadline) break;
        const decision = terminalDecision(snapshot);
        if (decision) {
          const finalized = await this.dependencies.store.finalize(snapshot.id, decision.status, decision.reason);
          leaseHeld = false;
          return finalized;
        }

        let page;
        try {
          page = await this.dependencies.fetchFollowerPage({
            handle: snapshot.target.username,
            ...(snapshot.nextCursor !== null ? { cursor: snapshot.nextCursor } : {}),
            apiKey,
            deadline,
            diagnosticContext: { jobId: snapshot.id },
          });
        } catch (error) {
          if (error instanceof FollowerPaginationIntegrityError) {
            const finalized = await this.dependencies.store.finalize(
              snapshot.id,
              snapshot.uniqueRows > 0 ? "incomplete" : "failed",
              "pagination_integrity",
              "UPSTREAM_INVALID_RESPONSE",
            );
            leaseHeld = false;
            return finalized;
          }
          throw error;
        }

        const stableRows = page.followers.filter(
          (follower): follower is UnfollowerMember => typeof follower.instagramUserId === "string" && follower.instagramUserId.length > 0,
        );
        if (stableRows.length !== page.followers.length) {
          const finalized = await this.dependencies.store.finalize(
            snapshot.id,
            snapshot.uniqueRows > 0 ? "incomplete" : "failed",
            "stable_identity_unavailable",
            "UPSTREAM_INVALID_RESPONSE",
          );
          leaseHeld = false;
          return finalized;
        }

        snapshot = await this.dependencies.store.append({
          snapshotId: snapshot.id,
          leaseToken,
          expectedPage: snapshot.pagesFetched + 1,
          expectedCursor: snapshot.nextCursor,
          nextCursor: page.nextCursor ?? null,
          hasMore: page.hasMore,
          pageSize: page.pageSize,
          creditsUsed: page.creditsUsed,
          rows: stableRows,
        });
        const after = terminalDecision(snapshot);
        if (after) {
          const finalized = await this.dependencies.store.finalize(snapshot.id, after.status, after.reason);
          leaseHeld = false;
          return finalized;
        }
      }
      await release();
      return snapshot;
    } catch (error) {
      await release();
      throw error;
    }
  }

  private async compareSnapshots(previousId: string, currentId: string, previousCapturedAt: string) {
    const [previousMembers, currentMembers] = await Promise.all([
      this.dependencies.store.members(previousId),
      this.dependencies.store.members(currentId),
    ]);
    return diffRows(previousMembers, currentMembers, previousCapturedAt);
  }

  async countUnfollowers(snapshot: InternalUnfollowerSnapshot, subjectId: string): Promise<number> {
    if (snapshot.status !== "complete" || await this.dependencies.store.access(snapshot.id, subjectId) !== "authorized") {
      return 0;
    }
    const previous = await this.dependencies.store.previousComplete(snapshot);
    return previous?.status === "complete" && previous.completedAt
      ? (await this.compareSnapshots(previous.id, snapshot.id, previous.completedAt)).length
      : 0;
  }

  async publicSnapshot(snapshotId: string, subjectId: string, reused = false): Promise<PublicUnfollowerSnapshot> {
    const snapshot = await this.getSnapshot(snapshotId);
    const access = await this.dependencies.store.access(snapshotId, subjectId);
    const authorized = access === "authorized";
    const previous = await this.dependencies.store.previousComplete(snapshot);
    let unfollowers: UnfollowerResultRow[] = [];
    if (snapshot.status === "complete" && previous?.completedAt && authorized) {
      unfollowers = await this.compareSnapshots(previous.id, snapshot.id, previous.completedAt);
    }
    const nextRefreshAt = snapshot.completedAt
      ? new Date(Date.parse(snapshot.completedAt) + REFRESH_WINDOW_MS).toISOString()
      : null;
    const state = uiState(snapshot, previous !== null, reused, authorized);
    const milestone = state === "BASELINE_READY" || state === "TOO_SOON" ? "unfollower_baseline_ready" : state === "RESULT_READY" ? "unfollower_result_ready" : state === "INCOMPLETE" ? "unfollower_incomplete" : state === "FAILED" ? "unfollower_failed" : null;
    if (milestone && (authorized || access === "pending")) await reportEvent({ name: milestone, id: eventId(milestone, snapshot.id), user_id: analyticsSubjectId(subjectId), props: { product_line: "tracking" } });
    return {
      id: snapshot.id,
      state,
      status: snapshot.status,
      handle: snapshot.target.username,
      displayName: snapshot.target.displayName,
      avatarUrl: snapshot.target.avatarUrl,
      profileFollowerCount: snapshot.profileFollowerCount,
      capturedAt: snapshot.completedAt,
      previousCapturedAt: previous?.completedAt ?? null,
      nextRefreshAt,
      unfollowerCount: snapshot.status === "complete" && previous && authorized ? unfollowers.length : null,
      unfollowers,
      csvAvailable: authorized && unfollowers.length > 0,
      canContinue: access === "pending" && isActive(snapshot),
      reused,
    };
  }
}

export function createUnfollowerTrackerService(dependencies: Partial<Dependencies> = {}) {
  return new UnfollowerTrackerService({
    store: dependencies.store ?? getUnfollowerTrackerStore(),
    fetchFollowerPage: dependencies.fetchFollowerPage ?? fetchInstagramFollowerPage,
    getApiKey: dependencies.getApiKey ?? (() => getServerConfig().apiKey),
    now: dependencies.now ?? Date.now,
    pagesPerBatch: dependencies.pagesPerBatch ?? EXPORT_JOB_PAGES_PER_BATCH,
    batchTimeBudgetMs: dependencies.batchTimeBudgetMs ?? EXPORT_JOB_BATCH_TIME_BUDGET_MS,
  });
}

export function generateUnfollowerCsv(rows: UnfollowerResultRow[]): string {
  const escape = (value: string | boolean | null): string => {
    if (value === null) return "";
    const safe = /^[\t\r ]*[=+\-@]/.test(String(value)) ? `'${value}` : String(value);
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const header = "username,full_name,verified,profile_url,previously_seen,current_status";
  const lines = rows.map((row) => [row.username, row.fullName, row.verified, row.profileUrl, row.previouslySeen, row.currentStatus].map(escape).join(","));
  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}
