import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BillingConfigurationError } from "@/lib/billing/store";
import type {
  FollowingViewerAccess,
  FollowingViewerCacheRun,
  FollowingViewerProfile,
  FollowingViewerRow,
  FollowingViewerStore,
} from "@/lib/following-viewer/types";

type Admin = SupabaseClient;

function adminClient(environment: NodeJS.ProcessEnv = process.env): Admin {
  const url = environment.SUPABASE_URL?.trim();
  const key = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new BillingConfigurationError();
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

type RunRow = {
  id: string;
  instagram_handle: string;
  cache_date: string;
  profile_username: string;
  profile_display_name: string | null;
  profile_avatar_url: string | null;
  profile_following_count: number;
  status: "active" | "complete" | "failed";
  next_cursor: string | null;
  has_more: boolean;
  unique_rows: number;
  pages_fetched: number;
  credits_used: number;
};

function mapRun(row: RunRow): FollowingViewerCacheRun {
  return {
    id: row.id,
    handle: row.instagram_handle,
    cacheDate: row.cache_date,
    profile: {
      username: row.profile_username,
      ...(row.profile_display_name ? { displayName: row.profile_display_name } : {}),
      ...(row.profile_avatar_url ? { avatarUrl: row.profile_avatar_url } : {}),
      followingCount: row.profile_following_count,
    },
    status: row.status,
    ...(row.next_cursor ? { nextCursor: row.next_cursor } : {}),
    hasMore: row.has_more,
    uniqueRows: row.unique_rows,
    pagesFetched: row.pages_fetched,
    creditsUsed: row.credits_used,
  };
}

function mapAccess(row: { rows_unlocked: number; turnstile_verified_at?: string | null }): FollowingViewerAccess {
  return {
    rowsUnlocked: row.rows_unlocked,
    ...(row.turnstile_verified_at ? { verifiedAt: row.turnstile_verified_at } : {}),
  };
}

export class SupabaseFollowingViewerStore implements FollowingViewerStore {
  constructor(private readonly admin: Admin = adminClient()) {}

  async findTodayRun(handle: string, cacheDate: string) {
    const result = await this.admin.from("following_cache_runs").select("*")
      .eq("instagram_handle", handle).eq("cache_date", cacheDate).maybeSingle();
    if (result.error) throw new Error("Following cache could not be read.");
    return result.data ? mapRun(result.data as RunRow) : null;
  }

  async createRun(input: { handle: string; cacheDate: string; profile: FollowingViewerProfile }) {
    const result = await this.admin.from("following_cache_runs").insert({
      instagram_handle: input.handle,
      cache_date: input.cacheDate,
      profile_username: input.profile.username,
      profile_display_name: input.profile.displayName ?? null,
      profile_avatar_url: input.profile.avatarUrl ?? null,
      profile_following_count: input.profile.followingCount,
    }).select("*").single();
    if (result.error) {
      const existing = await this.findTodayRun(input.handle, input.cacheDate);
      if (existing) return existing;
      throw new Error("Following cache could not be created.");
    }
    return mapRun(result.data as RunRow);
  }

  async getRun(id: string) {
    const result = await this.admin.from("following_cache_runs").select("*").eq("id", id).maybeSingle();
    if (result.error) throw new Error("Following cache could not be read.");
    return result.data ? mapRun(result.data as RunRow) : null;
  }

  async authorize(subjectId: string, runId: string) {
    const result = await this.admin.rpc("authorize_following_viewer", {
      p_subject_id: subjectId,
      p_cache_run_id: runId,
    });
    if (result.error) throw new Error("Following access could not be authorized.");
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as {
      rows_unlocked: number;
      turnstile_verified_at: string;
    };
    return mapAccess(row);
  }

  async getAccess(subjectId: string, runId: string) {
    const result = await this.admin.from("following_viewer_access").select("rows_unlocked,turnstile_verified_at")
      .eq("billing_subject_id", subjectId).eq("cache_run_id", runId).maybeSingle();
    if (result.error) throw new Error("Following access could not be read.");
    return result.data ? mapAccess(result.data) : null;
  }

  async claim(runId: string, leaseToken: string) {
    const result = await this.admin.rpc("claim_following_cache_run", {
      p_cache_run_id: runId,
      p_lease_token: leaseToken,
      p_lease_seconds: 75,
    });
    if (result.error) throw new Error("Following cache lease could not be claimed.");
    return result.data === true;
  }

  async appendPage(input: {
    runId: string;
    leaseToken: string;
    rows: FollowingViewerRow[];
    nextCursor?: string;
    hasMore: boolean;
    creditsUsed: number;
  }) {
    const result = await this.admin.rpc("append_following_cache_page", {
      p_cache_run_id: input.runId,
      p_lease_token: input.leaseToken,
      p_rows: input.rows,
      p_next_cursor: input.nextCursor ?? null,
      p_has_more: input.hasMore,
      p_credits_used: input.creditsUsed,
    });
    if (result.error) throw new Error("Following cache checkpoint failed.");
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as RunRow;
    return mapRun(row);
  }

  async release(runId: string, leaseToken: string) {
    const result = await this.admin.rpc("release_following_cache_run", {
      p_cache_run_id: runId,
      p_lease_token: leaseToken,
    });
    if (result.error) throw new Error("Following cache lease could not be released.");
  }

  async unlock(input: { subjectId: string; runId: string; targetRows: number }) {
    const result = await this.admin.rpc("unlock_following_viewer_rows", {
      p_subject_id: input.subjectId,
      p_cache_run_id: input.runId,
      p_target_rows: input.targetRows,
    });
    if (result.error) {
      if (result.error.message.includes("ALLOWANCE_EXHAUSTED")) {
        throw new Error("ALLOWANCE_EXHAUSTED");
      }
      throw new Error("Following rows could not be unlocked.");
    }
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as { rows_unlocked: number };
    return mapAccess(row);
  }

  async getRows(runId: string, offset: number, limit: number) {
    const result = await this.admin.from("following_cache_rows")
      .select("username,full_name,verified,profile_url,avatar_url")
      .eq("cache_run_id", runId).order("ordinal", { ascending: true }).range(offset, offset + limit - 1);
    if (result.error) throw new Error("Following rows could not be read.");
    return (result.data ?? []).map((row) => ({
      username: row.username,
      ...(row.full_name ? { fullName: row.full_name } : {}),
      ...(typeof row.verified === "boolean" ? { isVerified: row.verified } : {}),
      profileUrl: row.profile_url,
      ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
    }));
  }
}
