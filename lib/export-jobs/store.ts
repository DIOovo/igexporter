import "server-only";

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BillingConfigurationError } from "@/lib/billing/store";
import { AppError } from "@/lib/socialcrawl/errors";
import { EXPORT_JOB_MAX_TOTAL_PAGES } from "@/lib/config";
import { EXPORT_JOB_DOWNLOAD_TTL_SECONDS } from "@/lib/export-jobs/constants";
import type {
  AppendExportJobPageInput,
  AppendExportJobPageResult,
  ClaimedExportJobBatch,
  ClaimExportJobBatchInput,
  CreateExportJobInput,
  ExportJobStatus,
  FinalizeExportJobInput,
  InternalExportJob,
} from "@/lib/export-jobs/types";
import type { InstagramFollower } from "@/types/instagram";

const DEFAULT_ACTIVE_TTL_SECONDS = 3_600;
const DEFAULT_LEASE_SECONDS = 75;

type Admin = SupabaseClient;

interface ExportJobRpcRow {
  job_id: string;
  billing_subject_id: string;
  usage_id: string;
  instagram_handle: string;
  job_status: ExportJobStatus;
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
  download_expires_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  checkpoint_applied?: boolean;
}

/** Direct `export_jobs` table row shape (service_role read) before mapping. */
interface ExportJobTableRow {
  id: string;
  billing_subject_id: string;
  usage_id: string;
  instagram_handle: string;
  status: ExportJobStatus;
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
  download_expires_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface ExportJobRowTableRow {
  username: string;
  instagram_user_id: string | null;
  is_private: boolean | null;
  full_name: string | null;
  followers_count: number | null;
  profile_url: string | null;
  avatar_url: string | null;
  verified: boolean | null;
}

export class ExportJobLeaseConflictError extends Error {
  constructor() {
    super("Export job batch is already claimed.");
    this.name = "ExportJobLeaseConflictError";
  }
}

export class DailyExportLimitReachedError extends Error {
  constructor() {
    super("Daily export limit reached.");
    this.name = "DailyExportLimitReachedError";
  }
}

export class ActiveExportJobExistsError extends Error {
  constructor() {
    super("An active export job already exists.");
    this.name = "ActiveExportJobExistsError";
  }
}

function adminClient(environment: NodeJS.ProcessEnv = process.env): Admin {
  const url = environment.SUPABASE_URL?.trim();
  const key = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new BillingConfigurationError();
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function rpcRow(data: unknown, message: string): ExportJobRpcRow {
  const row = (Array.isArray(data) ? data[0] : data) as ExportJobRpcRow | null;
  if (!row || typeof row.job_id !== "string") throw new Error(message);
  return row;
}

function mapJob(row: ExportJobRpcRow): InternalExportJob {
  return {
    id: row.job_id,
    billingSubjectId: row.billing_subject_id,
    usageId: row.usage_id,
    instagramHandle: row.instagram_handle,
    status: row.job_status,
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
    downloadExpiresAt: row.download_expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

function tableRowToRpcRow(row: ExportJobTableRow): ExportJobRpcRow {
  return {
    job_id: row.id,
    billing_subject_id: row.billing_subject_id,
    usage_id: row.usage_id,
    instagram_handle: row.instagram_handle,
    job_status: row.status,
    reserved_rows: row.reserved_rows,
    unique_rows: row.unique_rows,
    provider_rows_received: row.provider_rows_received,
    duplicate_rows_dropped: row.duplicate_rows_dropped,
    quota_rows_skipped: row.quota_rows_skipped,
    pages_fetched: row.pages_fetched,
    credits_used: row.credits_used,
    next_cursor: row.next_cursor,
    has_more: row.has_more,
    max_total_pages: row.max_total_pages,
    stop_reason: row.stop_reason,
    error_code: row.error_code,
    lease_token: row.lease_token,
    lease_expires_at: row.lease_expires_at,
    active_expires_at: row.active_expires_at,
    download_expires_at: row.download_expires_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    completed_at: row.completed_at,
  };
}

function followerRow(row: AppendExportJobPageInput["rows"][number]) {
  return {
    username: row.username,
    instagram_user_id: row.instagramUserId ?? null,
    is_private: row.isPrivate ?? null,
    full_name: row.fullName ?? null,
    followers_count: row.followersCount ?? null,
    profile_url: row.profileUrl ?? null,
    avatar_url: row.avatarUrl ?? null,
    verified: row.verified ?? null,
  };
}

export class SupabaseExportJobStore {
  constructor(private readonly admin: Admin = adminClient()) {}

  async createJob(input: CreateExportJobInput): Promise<InternalExportJob> {
    const maxTotalPages = input.maxTotalPages ?? EXPORT_JOB_MAX_TOTAL_PAGES;
    if (
      !Number.isSafeInteger(maxTotalPages)
      || maxTotalPages <= 0
      || maxTotalPages > EXPORT_JOB_MAX_TOTAL_PAGES
    ) {
      throw new Error("Export job page limit is invalid.");
    }
    const result = await this.admin.rpc("create_export_job", {
      p_subject_id: input.billingSubjectId,
      p_job_id: randomUUID(),
      p_usage_id: randomUUID(),
      p_instagram_handle: input.instagramHandle,
      p_requested_rows: input.requestedRows,
      p_max_total_pages: maxTotalPages,
      p_ip_hash: input.ipHash,
      p_active_ttl_seconds: input.activeTtlSeconds ?? DEFAULT_ACTIVE_TTL_SECONDS,
    });
    if (result.error) {
      if (result.error.message?.includes("active export job already exists")) {
        throw new ActiveExportJobExistsError();
      }
      if (result.error.message?.includes("daily export limit reached")) {
        throw new DailyExportLimitReachedError();
      }
      if (result.error.message?.includes("insufficient export allowance")) {
        throw new AppError("ALLOWANCE_EXHAUSTED", 403);
      }
      throw new Error("Export job could not be created.");
    }
    return mapJob(rpcRow(result.data, "Export job creation returned no result."));
  }

  async getJob(jobId: string): Promise<InternalExportJob | null> {
    const result = await this.admin.from("export_jobs").select("*").eq("id", jobId).maybeSingle();
    if (result.error) throw new Error("Export job could not be read.");
    const row = result.data as ExportJobTableRow | null;
    return row ? mapJob(tableRowToRpcRow(row)) : null;
  }

  async getOwnedJob(jobId: string, billingSubjectId: string): Promise<InternalExportJob | null> {
    const result = await this.admin
      .from("export_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("billing_subject_id", billingSubjectId)
      .maybeSingle();
    if (result.error) throw new Error("Export job could not be read.");
    const row = result.data as ExportJobTableRow | null;
    return row ? mapJob(tableRowToRpcRow(row)) : null;
  }

  async listJobs(billingSubjectId: string, limit = 10): Promise<InternalExportJob[]> {
    const result = await this.admin
      .from("export_jobs")
      .select("*")
      .eq("billing_subject_id", billingSubjectId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (result.error) throw new Error("Export jobs could not be read.");
    const rows = (result.data ?? []) as ExportJobTableRow[];
    return rows.map((row) => mapJob(tableRowToRpcRow(row)));
  }

  async claimBatch(input: ClaimExportJobBatchInput): Promise<ClaimedExportJobBatch> {
    const leaseToken = randomUUID();
    const result = await this.admin.rpc("claim_export_job_batch", {
      p_job_id: input.jobId,
      p_subject_id: input.billingSubjectId,
      p_lease_token: leaseToken,
      p_lease_seconds: input.leaseSeconds ?? DEFAULT_LEASE_SECONDS,
    });
    if (result.error) {
      if (result.error.message?.includes("export job lease is active")) {
        throw new ExportJobLeaseConflictError();
      }
      throw new Error("Export job batch could not be claimed.");
    }
    return {
      job: mapJob(rpcRow(result.data, "Export job claim returned no result.")),
      leaseToken,
    };
  }

  async appendPage(input: AppendExportJobPageInput): Promise<AppendExportJobPageResult> {
    const result = await this.admin.rpc("append_export_job_page", {
      p_job_id: input.jobId,
      p_subject_id: input.billingSubjectId,
      p_lease_token: input.leaseToken,
      p_expected_page: input.expectedPage,
      p_expected_cursor: input.expectedCursor,
      p_next_cursor: input.nextCursor,
      p_has_more: input.hasMore,
      p_page_size: input.pageSize,
      p_credits_used: input.creditsUsed,
      p_rows: {
        rows: input.rows.map(followerRow),
        reported_total: input.reportedTotal ?? null,
        coverage_incomplete: input.coverageIncomplete ?? false,
      },
      p_active_ttl_seconds: input.activeTtlSeconds ?? DEFAULT_ACTIVE_TTL_SECONDS,
    });
    if (result.error) throw new Error("Export job page could not be persisted.");
    const row = rpcRow(result.data, "Export job checkpoint returned no result.");
    return { job: mapJob(row), applied: row.checkpoint_applied === true };
  }

  async releaseBatchLease(jobId: string, billingSubjectId: string, leaseToken: string): Promise<void> {
    const result = await this.admin.rpc("release_export_job_batch", {
      p_job_id: jobId,
      p_subject_id: billingSubjectId,
      p_lease_token: leaseToken,
    });
    if (result.error || result.data !== true) {
      throw new Error("Export job batch lease could not be released.");
    }
  }

  async finalize(input: FinalizeExportJobInput): Promise<InternalExportJob> {
    const result = await this.admin.rpc("finalize_export_job", {
      p_job_id: input.jobId,
      p_subject_id: input.billingSubjectId,
      p_status: input.status,
      p_stop_reason: input.stopReason,
      p_error_code: input.errorCode ?? null,
      p_download_ttl_seconds: input.downloadTtlSeconds ?? EXPORT_JOB_DOWNLOAD_TTL_SECONDS,
    });
    if (result.error) throw new Error("Export job could not be finalized.");
    return mapJob(rpcRow(result.data, "Export job finalization returned no result."));
  }

  async cancel(jobId: string, billingSubjectId: string): Promise<InternalExportJob> {
    const result = await this.admin.rpc("cancel_export_job", {
      p_job_id: jobId,
      p_subject_id: billingSubjectId,
      p_download_ttl_seconds: EXPORT_JOB_DOWNLOAD_TTL_SECONDS,
    });
    if (result.error) throw new Error("Export job could not be canceled.");
    return mapJob(rpcRow(result.data, "Export job cancellation returned no result."));
  }

  async getRows(
    jobId: string,
    offset: number,
    limit: number,
  ): Promise<InstagramFollower[]> {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error("Export job row range is invalid.");
    }

    const result = await this.admin
      .from("export_job_rows")
      .select("username,full_name,followers_count,profile_url,avatar_url,verified,instagram_user_id,is_private")
      .eq("job_id", jobId)
      .order("ordinal", { ascending: true })
      .range(offset, offset + limit - 1);
    if (result.error) throw new Error("Export job rows could not be read.");

    return ((result.data ?? []) as ExportJobRowTableRow[]).map((row) => ({
      username: row.username,
      ...(row.instagram_user_id !== null ? { instagramUserId: row.instagram_user_id } : {}),
      ...(row.is_private !== null ? { isPrivate: row.is_private } : {}),
      ...(row.full_name !== null ? { fullName: row.full_name } : {}),
      ...(row.followers_count !== null ? { followersCount: row.followers_count } : {}),
      ...(row.profile_url !== null ? { profileUrl: row.profile_url } : {}),
      ...(row.avatar_url !== null ? { avatarUrl: row.avatar_url } : {}),
      ...(row.verified !== null ? { verified: row.verified } : {}),
    }));
  }

  async expire(limit = 100): Promise<number> {
    const result = await this.admin.rpc("expire_export_jobs", { p_limit: limit });
    if (result.error) throw new Error("Expired export jobs could not be finalized.");
    if (typeof result.data !== "number") throw new Error("Export job expiry returned no result.");
    return result.data;
  }
}

export type ExportJobStore = Pick<
  SupabaseExportJobStore,
  | "createJob"
  | "getJob"
  | "getOwnedJob"
  | "listJobs"
  | "claimBatch"
  | "appendPage"
  | "releaseBatchLease"
  | "finalize"
  | "cancel"
  | "getRows"
  | "expire"
>;

export function getExportJobStore(): SupabaseExportJobStore {
  return new SupabaseExportJobStore();
}
