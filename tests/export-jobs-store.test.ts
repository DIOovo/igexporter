import { describe, expect, it, vi } from "vitest";

import { EXPORT_JOB_MAX_TOTAL_PAGES } from "@/lib/config";
import {
  ActiveExportJobExistsError,
  ExportJobLeaseConflictError,
  SupabaseExportJobStore,
} from "@/lib/export-jobs/store";

const jobRow = {
  job_id: "00000000-0000-4000-8000-000000000001",
  billing_subject_id: "00000000-0000-4000-8000-000000000002",
  usage_id: "00000000-0000-4000-8000-000000000003",
  instagram_handle: "example.user",
  job_status: "running",
  reserved_rows: 500,
  unique_rows: 45,
  provider_rows_received: 50,
  duplicate_rows_dropped: 3,
  quota_rows_skipped: 2,
  pages_fetched: 1,
  credits_used: 5,
  next_cursor: "server-only-cursor",
  has_more: true,
  max_total_pages: 200,
  stop_reason: null,
  error_code: null,
  lease_token: "00000000-0000-4000-8000-000000000004",
  lease_expires_at: "2026-09-11T00:01:15.000Z",
  active_expires_at: "2026-09-11T01:00:00.000Z",
  download_expires_at: null,
  created_at: "2026-09-11T00:00:00.000Z",
  updated_at: "2026-09-11T00:00:10.000Z",
  completed_at: null,
} as const;
const ipHash = "a".repeat(64);

describe("export job store", () => {
  it("maps diagnostics from direct owned and list table reads", async () => {
    const { job_id, job_status, ...columns } = jobRow;
    const tableRow = { ...columns, id: job_id, status: job_status };
    const maybeSingle = vi.fn().mockResolvedValue({ data: tableRow, error: null });
    const limit = vi.fn().mockResolvedValue({ data: [tableRow], error: null });
    const chain = {
      eq: vi.fn(),
      maybeSingle,
      order: vi.fn(() => ({ limit })),
    };
    chain.eq.mockReturnValue(chain);
    const store = new SupabaseExportJobStore({ from: vi.fn(() => ({ select: vi.fn(() => chain) })) } as never);
    const expected = { providerRowsReceived: 50, duplicateRowsDropped: 3, quotaRowsSkipped: 2, uniqueRows: 45 };
    expect(await store.getJob(job_id)).toMatchObject(expected);
    expect(await store.getOwnedJob(job_id, jobRow.billing_subject_id)).toMatchObject(expected);
    expect((await store.listJobs(jobRow.billing_subject_id))[0]).toMatchObject(expected);
  });
  it("uses a dedicated total-page limit without changing the synchronous limit", () => {
    expect(EXPORT_JOB_MAX_TOTAL_PAGES).toBe(200);
  });

  it("rejects a job limit above the dedicated server maximum before persistence", async () => {
    const rpc = vi.fn();
    const store = new SupabaseExportJobStore({ rpc } as never);

    await expect(store.createJob({
      billingSubjectId: jobRow.billing_subject_id,
      ipHash,
      instagramHandle: "example.user",
      requestedRows: 500,
      maxTotalPages: 201,
    })).rejects.toThrow("Export job page limit is invalid.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("delegates reservation and job creation to one atomic RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: jobRow, error: null });
    const store = new SupabaseExportJobStore({ rpc } as never);

    const job = await store.createJob({
      billingSubjectId: jobRow.billing_subject_id,
      ipHash,
      instagramHandle: "example.user",
      requestedRows: 500,
      maxTotalPages: 200,
    });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("create_export_job", {
      p_subject_id: jobRow.billing_subject_id,
      p_job_id: expect.any(String),
      p_usage_id: expect.any(String),
      p_instagram_handle: "example.user",
      p_requested_rows: 500,
      p_max_total_pages: 200,
      p_ip_hash: ipHash,
      p_active_ttl_seconds: 3600,
    });
    expect(job).toMatchObject({
      id: jobRow.job_id,
      providerRowsReceived: 50,
      duplicateRowsDropped: 3,
      quotaRowsSkipped: 2,
      usageId: jobRow.usage_id,
      nextCursor: "server-only-cursor",
    });
  });

  it("classifies the atomic daily-limit rejection without exposing database details", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "daily export limit reached" },
    });
    const store = new SupabaseExportJobStore({ rpc } as never);

    await expect(store.createJob({
      billingSubjectId: jobRow.billing_subject_id,
      ipHash,
      instagramHandle: "example.user",
      requestedRows: 500,
    })).rejects.toMatchObject({ name: "DailyExportLimitReachedError" });
  });

  it("classifies an active-job conflict without exposing database details", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "active export job already exists" },
    });
    const store = new SupabaseExportJobStore({ rpc } as never);

    await expect(store.createJob({
      billingSubjectId: jobRow.billing_subject_id,
      ipHash,
      instagramHandle: "example.user",
      requestedRows: 500,
    })).rejects.toBeInstanceOf(ActiveExportJobExistsError);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("claims a short lease through the ownership-enforcing RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: jobRow, error: null });
    const store = new SupabaseExportJobStore({ rpc } as never);

    const claim = await store.claimBatch({
      jobId: jobRow.job_id,
      billingSubjectId: jobRow.billing_subject_id,
    });

    expect(rpc).toHaveBeenCalledWith("claim_export_job_batch", {
      p_job_id: jobRow.job_id,
      p_subject_id: jobRow.billing_subject_id,
      p_lease_token: expect.any(String),
      p_lease_seconds: 75,
    });
    expect(claim.leaseToken).toEqual(expect.any(String));
  });

  it("serializes only validated follower fields into an atomic page checkpoint", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { ...jobRow, checkpoint_applied: true },
      error: null,
    });
    const store = new SupabaseExportJobStore({ rpc } as never);

    const result = await store.appendPage({
      jobId: jobRow.job_id,
      billingSubjectId: jobRow.billing_subject_id,
      leaseToken: jobRow.lease_token,
      expectedPage: 2,
      expectedCursor: "server-only-cursor",
      nextCursor: "next-server-only-cursor",
      hasMore: true,
      pageSize: 50,
      creditsUsed: 5,
      reportedTotal: 250,
      coverageIncomplete: true,
      rows: [{
        username: "follower.one",
        instagramUserId: "90071992547409931",
        isPrivate: false,
        fullName: "Follower One",
        followersCount: 12,
        profileUrl: "https://www.instagram.com/follower.one/",
        avatarUrl: "https://example.com/avatar.jpg",
        verified: false,
      }],
    });

    expect(rpc).toHaveBeenCalledWith("append_export_job_page", {
      p_job_id: jobRow.job_id,
      p_subject_id: jobRow.billing_subject_id,
      p_lease_token: jobRow.lease_token,
      p_expected_page: 2,
      p_expected_cursor: "server-only-cursor",
      p_next_cursor: "next-server-only-cursor",
      p_has_more: true,
      p_page_size: 50,
      p_credits_used: 5,
      p_rows: {
        reported_total: 250,
        coverage_incomplete: true,
        rows: [{
          username: "follower.one",
          instagram_user_id: "90071992547409931",
          is_private: false,
          full_name: "Follower One",
          followers_count: 12,
          profile_url: "https://www.instagram.com/follower.one/",
          avatar_url: "https://example.com/avatar.jpg",
          verified: false,
        }],
      },
      p_active_ttl_seconds: 3600,
    });
    expect(result.applied).toBe(true);
  });

  it("does not leak database errors from persistence operations", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "cursor=value-that-must-not-leak" },
    });
    const store = new SupabaseExportJobStore({ rpc } as never);

    await expect(store.claimBatch({
      jobId: jobRow.job_id,
      billingSubjectId: jobRow.billing_subject_id,
    })).rejects.toThrow("Export job batch could not be claimed.");
    await expect(store.claimBatch({
      jobId: jobRow.job_id,
      billingSubjectId: jobRow.billing_subject_id,
    })).rejects.not.toThrow("value-that-must-not-leak");
  });

  it("classifies an active lease without exposing the database message", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "export job lease is active" },
    });
    const store = new SupabaseExportJobStore({ rpc } as never);

    await expect(store.claimBatch({
      jobId: jobRow.job_id,
      billingSubjectId: jobRow.billing_subject_id,
    })).rejects.toBeInstanceOf(ExportJobLeaseConflictError);
  });

  it("reads persisted rows through an explicit ordinal range", async () => {
    const range = vi.fn().mockResolvedValue({
      data: [{
        username: "follower.one",
        instagram_user_id: "90071992547409931",
        is_private: false,
        full_name: "Follower One",
        followers_count: 12,
        profile_url: "https://www.instagram.com/follower.one/",
        avatar_url: null,
        verified: false,
      }],
      error: null,
    });
    const order = vi.fn(() => ({ range }));
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    const store = new SupabaseExportJobStore({ from } as never);

    const rows = await store.getRows(jobRow.job_id, 1_000, 500);

    expect(from).toHaveBeenCalledWith("export_job_rows");
    expect(order).toHaveBeenCalledWith("ordinal", { ascending: true });
    expect(range).toHaveBeenCalledWith(1_000, 1_499);
    expect(rows).toEqual([{
      username: "follower.one",
      instagramUserId: "90071992547409931",
      isPrivate: false,
      fullName: "Follower One",
      followersCount: 12,
      profileUrl: "https://www.instagram.com/follower.one/",
      verified: false,
    }]);
  });
});
