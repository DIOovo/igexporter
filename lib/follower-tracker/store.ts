import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { FollowerSnapshot, TrackedAccount } from "@/lib/follower-tracker/types";

export class FollowerTrackerConfigurationError extends Error {
  constructor() {
    super("Follower tracker storage is not configured.");
    this.name = "FollowerTrackerConfigurationError";
  }
}

type Admin = SupabaseClient;

function adminClient(environment: NodeJS.ProcessEnv = process.env): Admin {
  const url = environment.SUPABASE_URL?.trim();
  const key = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new FollowerTrackerConfigurationError();
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function fail(error: { message: string } | null, message: string): void {
  if (error) throw new Error(message);
}

interface AccountRow {
  id: string;
  billing_subject_id: string;
  instagram_handle: string;
  created_at: string;
  updated_at: string;
}

interface SnapshotRow {
  id: string;
  tracked_account_id: string;
  followers_count: number;
  following_count: number | null;
  posts_count: number | null;
  created_at: string;
}

function mapAccount(row: AccountRow): TrackedAccount {
  return {
    id: row.id,
    billingSubjectId: row.billing_subject_id,
    instagramHandle: row.instagram_handle,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSnapshot(row: SnapshotRow): FollowerSnapshot {
  return {
    id: row.id,
    trackedAccountId: row.tracked_account_id,
    followersCount: row.followers_count,
    followingCount: row.following_count,
    postsCount: row.posts_count,
    createdAt: row.created_at,
  };
}

export class FollowerTrackerStoreImpl {
  constructor(private readonly admin: Admin = adminClient()) {}

  async findTrackedAccount(subjectId: string, handle: string): Promise<TrackedAccount | null> {
    const result = await this.admin.from("tracked_accounts")
      .select("id,billing_subject_id,instagram_handle,created_at,updated_at")
      .eq("billing_subject_id", subjectId)
      .eq("instagram_handle", handle)
      .maybeSingle();
    fail(result.error, "Tracked account could not be loaded.");
    return result.data ? mapAccount(result.data as AccountRow) : null;
  }

  async createTrackedAccount(subjectId: string, handle: string): Promise<TrackedAccount> {
    const inserted = await this.admin.from("tracked_accounts")
      .insert({ billing_subject_id: subjectId, instagram_handle: handle })
      .select("id,billing_subject_id,instagram_handle,created_at,updated_at")
      .single();
    if (!inserted.error && inserted.data) return mapAccount(inserted.data as AccountRow);
    if (inserted.error?.code !== "23505") {
      fail(inserted.error, "Tracked account could not be persisted.");
    }
    const existing = await this.findTrackedAccount(subjectId, handle);
    if (!existing) throw new Error("Tracked account could not be persisted.");
    return existing;
  }

  async countTrackedAccounts(subjectId: string): Promise<number> {
    const result = await this.admin.from("tracked_accounts")
      .select("id", { count: "exact", head: true })
      .eq("billing_subject_id", subjectId);
    fail(result.error, "Tracked accounts could not be counted.");
    return result.count ?? 0;
  }

  async getLatestSnapshot(accountId: string): Promise<FollowerSnapshot | null> {
    const result = await this.admin.from("follower_snapshots")
      .select("id,tracked_account_id,followers_count,following_count,posts_count,created_at")
      .eq("tracked_account_id", accountId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    fail(result.error, "Latest snapshot could not be loaded.");
    return result.data ? mapSnapshot(result.data as SnapshotRow) : null;
  }

  async insertSnapshot(
    accountId: string,
    values: { followersCount: number; followingCount: number | null; postsCount: number | null },
  ): Promise<FollowerSnapshot> {
    const result = await this.admin.from("follower_snapshots")
      .insert({
        tracked_account_id: accountId,
        followers_count: values.followersCount,
        following_count: values.followingCount,
        posts_count: values.postsCount,
      })
      .select("id,tracked_account_id,followers_count,following_count,posts_count,created_at")
      .single();
    fail(result.error, "Snapshot could not be persisted.");
    return mapSnapshot(result.data as SnapshotRow);
  }

  async listSnapshots(accountId: string): Promise<FollowerSnapshot[]> {
    const result = await this.admin.from("follower_snapshots")
      .select("id,tracked_account_id,followers_count,following_count,posts_count,created_at")
      .eq("tracked_account_id", accountId)
      .order("created_at", { ascending: true });
    fail(result.error, "Snapshots could not be loaded.");
    return (result.data ?? []).map((row) => mapSnapshot(row as SnapshotRow));
  }
}

export type FollowerTrackerStore = FollowerTrackerStoreImpl;

export function getFollowerTrackerStore(): FollowerTrackerStore {
  return new FollowerTrackerStoreImpl();
}