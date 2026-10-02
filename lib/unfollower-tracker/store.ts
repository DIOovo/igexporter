import "server-only";

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BillingConfigurationError } from "@/lib/billing/store";
import type {
  AppendUnfollowerPageInput,
  InternalUnfollowerSnapshot,
  StartUnfollowerSnapshotResult,
  UnfollowerMember,
  UnfollowerAccessStatus,
  UnfollowerSnapshotStatus,
} from "@/lib/unfollower-tracker/types";

type Admin = SupabaseClient;

interface SnapshotRpcRow {
  snapshot_id: string;
  target_id: string;
  usage_id: string | null;
  snapshot_status: UnfollowerSnapshotStatus;
  profile_follower_count: number;
  reserved_rows: number;
  unique_rows: number;
  provider_rows_received: number;
  duplicate_rows_dropped: number;
  quota_rows_skipped: number;
  pages_fetched: number;
  credits_used: number;
  next_cursor: string | null;
  has_more: boolean;
  max_total_pages: number;
  stop_reason: string | null;
  error_code: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  active_expires_at: string;
  created_at: string;
  completed_at: string | null;
  start_kind?: "created" | "active" | "shared_active" | "reused" | "unavailable";
  checkpoint_applied?: boolean;
}

interface TargetRow {
  id: string;
  instagram_user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  latest_profile_follower_count: number;
}

function adminClient(environment: NodeJS.ProcessEnv = process.env): Admin {
  const url = environment.SUPABASE_URL?.trim();
  const key = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new BillingConfigurationError();
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function rpcRow(data: unknown, message: string): SnapshotRpcRow {
  const row = (Array.isArray(data) ? data[0] : data) as SnapshotRpcRow | null;
  if (!row || typeof row.snapshot_id !== "string") throw new Error(message);
  return row;
}

function mapTarget(row: TargetRow) {
  return {
    id: row.id,
    instagramUserId: row.instagram_user_id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    profileFollowerCount: row.latest_profile_follower_count,
  };
}

async function requireTarget(admin: Admin, targetId: string): Promise<TargetRow> {
  const result = await admin.from("unfollower_targets")
    .select("id,instagram_user_id,username,display_name,avatar_url,latest_profile_follower_count")
    .eq("id", targetId)
    .single();
  if (result.error || !result.data) throw new Error("Unfollower target could not be loaded.");
  return result.data as TargetRow;
}

async function mapSnapshot(admin: Admin, row: SnapshotRpcRow): Promise<InternalUnfollowerSnapshot> {
  const target = await requireTarget(admin, row.target_id);
  return {
    id: row.snapshot_id,
    targetId: row.target_id,
    usageId: row.usage_id,
    status: row.snapshot_status,
    profileFollowerCount: row.profile_follower_count,
    reservedRows: row.reserved_rows,
    uniqueRows: row.unique_rows,
    providerRowsReceived: row.provider_rows_received,
    duplicateRowsDropped: row.duplicate_rows_dropped,
    quotaRowsSkipped: row.quota_rows_skipped,
    pagesFetched: row.pages_fetched,
    creditsUsed: row.credits_used,
    nextCursor: row.next_cursor,
    hasMore: row.has_more,
    maxTotalPages: row.max_total_pages,
    stopReason: row.stop_reason,
    errorCode: row.error_code,
    leaseToken: row.lease_token,
    leaseExpiresAt: row.lease_expires_at,
    activeExpiresAt: row.active_expires_at,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    target: mapTarget(target),
  };
}

function tableToRpc(row: Record<string, unknown>): SnapshotRpcRow {
  return {
    snapshot_id: row.id as string,
    target_id: row.target_id as string,
    usage_id: (row.usage_id as string | null) ?? null,
    snapshot_status: row.status as UnfollowerSnapshotStatus,
    profile_follower_count: row.profile_follower_count as number,
    reserved_rows: row.reserved_rows as number,
    unique_rows: row.unique_rows as number,
    provider_rows_received: row.provider_rows_received as number,
    duplicate_rows_dropped: row.duplicate_rows_dropped as number,
    quota_rows_skipped: row.quota_rows_skipped as number,
    pages_fetched: row.pages_fetched as number,
    credits_used: row.credits_used as number,
    next_cursor: row.next_cursor as string | null,
    has_more: row.has_more as boolean,
    max_total_pages: row.max_total_pages as number,
    stop_reason: row.stop_reason as string | null,
    error_code: row.error_code as string | null,
    lease_token: row.lease_token as string | null,
    lease_expires_at: row.lease_expires_at as string | null,
    active_expires_at: row.active_expires_at as string,
    created_at: row.created_at as string,
    completed_at: row.completed_at as string | null,
  };
}

export class UnfollowerSnapshotLeaseConflictError extends Error {}
export class UnfollowerSnapshotAllowanceError extends Error {}
export class UnfollowerSnapshotTooLargeError extends Error {}
export class TrackingEntitlementRequiredError extends Error {}
export class TrackingCapacityExceededError extends Error {}

export class SupabaseUnfollowerTrackerStore {
  constructor(private readonly admin: Admin = adminClient()) {}

  async start(input: {
    subjectId: string;
    instagramUserId: string;
    username: string;
    displayName?: string;
    avatarUrl?: string;
    profileFollowerCount: number;
    supportedSnapshotRows: number;
    maxTotalPages: number;
  }): Promise<StartUnfollowerSnapshotResult> {
    const result = await this.admin.rpc("start_tracking_snapshot", {
      p_subject_id: input.subjectId,
      p_snapshot_id: randomUUID(),
      p_instagram_user_id: input.instagramUserId,
      p_username: input.username,
      p_display_name: input.displayName ?? null,
      p_avatar_url: input.avatarUrl ?? null,
      p_profile_follower_count: input.profileFollowerCount,
      p_supported_snapshot_rows: input.supportedSnapshotRows,
      p_max_total_pages: input.maxTotalPages,
      p_active_ttl_seconds: 3_600,
      p_refresh_hours: 24,
    });
    if (result.error) {
      if (result.error.message?.includes("paid tracking entitlement required")) {
        throw new TrackingEntitlementRequiredError();
      }
      if (result.error.message?.includes("tracking capacity exceeded")) {
        throw new TrackingCapacityExceededError();
      }
      if (result.error.message?.includes("exceeds supported capacity")) {
        throw new UnfollowerSnapshotTooLargeError();
      }
      throw new Error(result.error.message || "Unfollower snapshot could not be started.");
    }
    const row = rpcRow(result.data, "Unfollower snapshot start returned no result.");
    return { snapshot: await mapSnapshot(this.admin, row), kind: row.start_kind ?? "created" };
  }

  async get(snapshotId: string): Promise<InternalUnfollowerSnapshot | null> {
    const result = await this.admin.from("unfollower_snapshots").select("*").eq("id", snapshotId).maybeSingle();
    if (result.error) throw new Error("Unfollower snapshot could not be loaded.");
    return result.data ? mapSnapshot(this.admin, tableToRpc(result.data as Record<string, unknown>)) : null;
  }

  async access(snapshotId: string, subjectId: string): Promise<UnfollowerAccessStatus> {
    const result = await this.admin.rpc("tracking_unfollower_snapshot_access_status", {
      p_snapshot_id: snapshotId,
      p_subject_id: subjectId,
    });
    if (result.error) throw new Error("Unfollower snapshot access could not be loaded.");
    return result.data === "pending" || result.data === "authorized" ? result.data : null;
  }

  async cleanupExpired(limit = 10): Promise<number> {
    const result = await this.admin.rpc("expire_unfollower_snapshots", {
      p_target_id: null,
      p_limit: limit,
    });
    if (result.error || typeof result.data !== "number") {
      throw new Error("Expired unfollower snapshots could not be cleaned up.");
    }
    return result.data;
  }

  async claim(snapshotId: string): Promise<{ snapshot: InternalUnfollowerSnapshot; leaseToken: string }> {
    const leaseToken = randomUUID();
    const result = await this.admin.rpc("claim_unfollower_snapshot_batch", {
      p_snapshot_id: snapshotId,
      p_lease_token: leaseToken,
      p_lease_seconds: 75,
    });
    if (result.error) {
      if (result.error.message?.includes("lease is active")) throw new UnfollowerSnapshotLeaseConflictError();
      throw new Error("Unfollower snapshot batch could not be claimed.");
    }
    return { snapshot: await mapSnapshot(this.admin, rpcRow(result.data, "Snapshot claim returned no result.")), leaseToken };
  }

  async append(input: AppendUnfollowerPageInput): Promise<InternalUnfollowerSnapshot> {
    const rows = input.rows.map((row) => ({
      instagram_user_id: row.instagramUserId,
      username: row.username,
      full_name: row.fullName ?? null,
      verified: row.verified ?? null,
      profile_url: row.profileUrl ?? null,
      avatar_url: row.avatarUrl ?? null,
    }));
    const result = await this.admin.rpc("append_tracking_snapshot_page", {
      p_snapshot_id: input.snapshotId,
      p_lease_token: input.leaseToken,
      p_expected_page: input.expectedPage,
      p_expected_cursor: input.expectedCursor,
      p_next_cursor: input.nextCursor,
      p_has_more: input.hasMore,
      p_page_size: input.pageSize,
      p_credits_used: input.creditsUsed,
      p_rows: rows,
      p_active_ttl_seconds: 3_600,
    });
    if (result.error) throw new Error("Unfollower snapshot page could not be persisted.");
    return mapSnapshot(this.admin, rpcRow(result.data, "Snapshot checkpoint returned no result."));
  }

  async release(snapshotId: string, leaseToken: string): Promise<void> {
    const result = await this.admin.rpc("release_unfollower_snapshot_batch", {
      p_snapshot_id: snapshotId,
      p_lease_token: leaseToken,
    });
    if (result.error || result.data !== true) throw new Error("Snapshot lease could not be released.");
  }

  async finalize(snapshotId: string, status: "complete" | "incomplete" | "failed", stopReason: string, errorCode?: string) {
    const result = await this.admin.rpc("finalize_tracking_snapshot", {
      p_snapshot_id: snapshotId,
      p_status: status,
      p_stop_reason: stopReason,
      p_error_code: errorCode ?? null,
    });
    if (result.error) throw new Error("Unfollower snapshot could not be finalized.");
    return mapSnapshot(this.admin, rpcRow(result.data, "Snapshot finalization returned no result."));
  }

  async previousComplete(snapshot: InternalUnfollowerSnapshot): Promise<InternalUnfollowerSnapshot | null> {
    const boundary = snapshot.completedAt ?? snapshot.createdAt;
    const result = await this.admin.from("unfollower_snapshots").select("*")
      .eq("target_id", snapshot.targetId).eq("status", "complete")
      .lt("completed_at", boundary).order("completed_at", { ascending: false }).limit(1).maybeSingle();
    if (result.error) throw new Error("Previous follower snapshot could not be loaded.");
    return result.data ? mapSnapshot(this.admin, tableToRpc(result.data as Record<string, unknown>)) : null;
  }

  async members(snapshotId: string): Promise<UnfollowerMember[]> {
    const members: UnfollowerMember[] = [];
    const chunkSize = 500;
    while (true) {
      const result = await this.admin.from("unfollower_snapshot_members")
        .select("instagram_user_id,username,full_name,verified,profile_url,avatar_url")
        .eq("snapshot_id", snapshotId).order("ordinal", { ascending: true })
        .range(members.length, members.length + chunkSize - 1);
      if (result.error) throw new Error("Follower snapshot members could not be loaded.");
      const rows = (result.data ?? []) as Array<Record<string, unknown>>;
      for (const row of rows) {
        members.push({
          instagramUserId: row.instagram_user_id as string,
          username: row.username as string,
          ...(row.full_name !== null ? { fullName: row.full_name as string } : {}),
          ...(row.verified !== null ? { verified: row.verified as boolean } : {}),
          ...(row.profile_url !== null ? { profileUrl: row.profile_url as string } : {}),
          ...(row.avatar_url !== null ? { avatarUrl: row.avatar_url as string } : {}),
        });
      }
      if (rows.length < chunkSize) break;
    }
    return members;
  }
}

export type UnfollowerTrackerStore = Pick<
  SupabaseUnfollowerTrackerStore,
  "start" | "get" | "claim" | "append" | "release" | "finalize" | "previousComplete" | "members"
  | "access" | "cleanupExpired"
>;
export function getUnfollowerTrackerStore(): UnfollowerTrackerStore {
  return new SupabaseUnfollowerTrackerStore();
}
