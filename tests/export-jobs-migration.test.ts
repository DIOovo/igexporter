import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const migrationUrl = new URL(
  "../supabase/migrations/004_resumable_export_jobs.sql",
  import.meta.url,
);

async function readMigration(): Promise<string> {
  return readFile(migrationUrl, "utf8");
}

function functionSection(migration: string, name: string, next: string): string {
  return migration.slice(
    migration.indexOf(`create or replace function public.${name}`),
    migration.indexOf(`create or replace function public.${next}`),
  );
}

describe("resumable export jobs migration", () => {
  it("is additive and creates constrained job and row storage", async () => {
    const migration = await readMigration();

    expect(migration).not.toMatch(/\btruncate\b/i);
    expect(migration).not.toMatch(/\bdrop\s+(?:table|column|schema)\b/i);
    expect(migration).toMatch(/create table if not exists public\.export_jobs/i);
    expect(migration).toMatch(/usage_id uuid not null unique references public\.entitlement_usage\(id\)/i);
    expect(migration).toMatch(/reserved_rows integer not null check \(reserved_rows > 0\)/i);
    expect(migration).toMatch(/unique_rows >= 0 and unique_rows <= reserved_rows/i);
    expect(migration).toMatch(/pages_fetched <= max_total_pages/i);
    expect(migration).toMatch(/create table if not exists public\.export_job_rows/i);
    expect(migration).toMatch(/primary key \(job_id, ordinal\)/i);
    expect(migration).toMatch(/unique \(job_id, username_normalized\)/i);
  });

  it("allows one active job while leaving terminal jobs unblocked", async () => {
    const migration = await readMigration();

    expect(migration).toMatch(
      /create unique index if not exists export_jobs_one_active_subject_unique[\s\S]*?on public\.export_jobs \(billing_subject_id\)[\s\S]*?where status in \('ready', 'running'\)/i,
    );
  });

  it("creates a reservation and job atomically in one security-definer RPC", async () => {
    const migration = await readMigration();
    const create = functionSection(migration, "create_export_job", "claim_export_job_batch");

    expect(create).toMatch(/language plpgsql security definer/i);
    expect(create).toMatch(/pg_advisory_xact_lock[\s\S]*?export-subject:/i);
    expect(create).toMatch(/from public\.reserve_export_rows\(v_subject_id, p_requested_rows, p_usage_id\)/i);
    expect(create).toMatch(/insert into public\.export_jobs/i);
    expect(create.match(/reserve_export_rows/g)).toHaveLength(1);
    expect(create.match(/insert into public\.export_jobs/g)).toHaveLength(1);
    expect(create).toMatch(/active export job already exists/i);
  });

  it("enforces ownership and a recoverable exclusive lease", async () => {
    const migration = await readMigration();
    const claim = functionSection(migration, "claim_export_job_batch", "append_export_job_page");

    expect(claim).toMatch(/resolve_export_job_subject\(p_subject_id\)/i);
    expect(claim).toMatch(/where id = p_job_id for update/i);
    expect(claim).toMatch(/v_job\.billing_subject_id <> v_subject_id/i);
    expect(claim).toMatch(/v_job\.lease_expires_at > now\(\)/i);
    expect(claim).toMatch(/export job lease is active/i);
    expect(claim).toMatch(/lease_expires_at = now\(\) \+ make_interval/i);
  });

  it("makes page checkpoints idempotent and bounded by reservation and page limits", async () => {
    const migration = await readMigration();
    const append = functionSection(migration, "append_export_job_page", "release_export_job_batch");

    expect(append).toMatch(/v_job\.lease_token is distinct from p_lease_token/i);
    expect(append).toMatch(/v_job\.next_cursor is distinct from p_expected_cursor/i);
    expect(append).toMatch(/p_expected_page = v_job\.pages_fetched[\s\S]*?last_input_cursor is not distinct from p_expected_cursor/i);
    expect(append).toMatch(/export_job_internal_result\(v_job, false\)/i);
    expect(append).toMatch(/on conflict do nothing/i);
    expect(append).toMatch(/get diagnostics v_affected = row_count/i);
    expect(append).toMatch(/v_job\.unique_rows \+ v_inserted >= v_job\.reserved_rows/i);
    expect(append).toMatch(/v_job\.pages_fetched >= v_job\.max_total_pages/i);
    expect(append).toMatch(/pages_fetched = pages_fetched \+ 1/i);
    expect(append).toMatch(/credits_used = credits_used \+ p_credits_used/i);
    expect(append).toMatch(/next_cursor = case when p_has_more then p_next_cursor else null end/i);
  });

  it("renews the active job and its existing reservation on progress", async () => {
    const migration = await readMigration();
    const append = functionSection(migration, "append_export_job_page", "release_export_job_batch");

    expect(append).toMatch(/update public\.entitlement_usage[\s\S]*?expires_at = greatest\(expires_at, v_expiry\)/i);
    expect(append).toMatch(/active_expires_at = greatest\(active_expires_at, v_expiry\)/i);
    expect(append).not.toMatch(/insert into public\.entitlement_usage/i);
  });

  it("settles actual unique rows once and makes terminal replay idempotent", async () => {
    const migration = await readMigration();
    const finalize = functionSection(migration, "finalize_export_job", "cancel_export_job");

    expect(finalize).toMatch(/if v_job\.status not in \('ready', 'running'\)[\s\S]*?return public\.export_job_internal_result\(v_job\)/i);
    expect(finalize).toMatch(/rows_consumed = v_job\.unique_rows/i);
    expect(finalize).toMatch(/p_status = 'failed' and v_job\.unique_rows = 0[\s\S]*?'released'/i);
    expect(finalize).toMatch(/v_usage\.status = 'committed' and v_usage\.rows_consumed <> v_job\.unique_rows/i);
    expect(finalize).toMatch(/completed_at = now\(\)/i);
  });

  it("releases zero-row cancellations and settles downloadable partial cancellations", async () => {
    const migration = await readMigration();
    const cancel = functionSection(migration, "cancel_export_job", "reserve_export_rows");

    expect(cancel).toMatch(/status = case when v_job\.unique_rows = 0 then 'released' else 'committed' end/i);
    expect(cancel).toMatch(/status = case when v_job\.unique_rows = 0 then 'canceled' else 'partial' end/i);
    expect(cancel).toMatch(/rows_consumed = v_job\.unique_rows/i);
  });

  it("expires stale jobs without discarding already persisted rows", async () => {
    const migration = await readMigration();
    const expire = functionSection(migration, "expire_export_jobs", "create_export_job");

    expect(expire).toMatch(/j\.active_expires_at <= now\(\) or u\.expires_at <= now\(\)/i);
    expect(expire).toMatch(/if v_job\.unique_rows = 0[\s\S]*?status = 'released'/i);
    expect(expire).toMatch(/status = 'committed', rows_consumed = v_job\.unique_rows/i);
    expect(expire).toMatch(/status = case when v_job\.unique_rows > 0 then 'partial' else 'expired' end/i);
    expect(expire).toMatch(/where j\.status in \('ready', 'running'\)/i);
  });

  it("moves jobs with their usage and rejects a two-active-job merge", async () => {
    const migration = await readMigration();
    const merge = migration.slice(
      migration.indexOf("create or replace function public.merge_billing_subject"),
      migration.indexOf("revoke all on function public.resolve_export_job_subject"),
    );

    expect(merge).toMatch(/from public\.export_jobs[\s\S]*?for update/i);
    expect(merge).toMatch(/pg_advisory_xact_lock[\s\S]*?p_source_subject_id/i);
    expect(merge).toMatch(/both billing subjects have active export jobs/i);
    expect(merge).toMatch(/update public\.export_jobs set billing_subject_id = p_target_subject_id/i);
    expect(merge).toMatch(/update public\.entitlement_usage set billing_subject_id = p_target_subject_id/i);
    expect(merge).not.toMatch(/insert into public\.entitlement_grants/i);
  });

  it("serializes verified recovery with job creation before taking row locks", async () => {
    const migration = await readMigration();
    const recovery = migration.slice(
      migration.indexOf("create or replace function public.verify_and_merge_billing_subject"),
      migration.indexOf("revoke all on function public.resolve_export_job_subject"),
    );

    expect(recovery).toMatch(/pg_advisory_xact_lock[\s\S]*?p_subject_id/i);
    expect(recovery.indexOf("pg_advisory_xact_lock")).toBeLessThan(
      recovery.indexOf("for update"),
    );
    expect(recovery).toMatch(/public\.merge_billing_subject\(p_subject_id, v_canonical_subject_id\)/i);
  });

  it("keeps cursor and row storage inaccessible to browser roles", async () => {
    const migration = await readMigration();

    expect(migration).toMatch(/alter table public\.export_jobs enable row level security/i);
    expect(migration).toMatch(/alter table public\.export_job_rows enable row level security/i);
    expect(migration).toMatch(/revoke all on table public\.export_jobs from public, anon, authenticated/i);
    expect(migration).toMatch(/revoke all on table public\.export_job_rows from public, anon, authenticated/i);
    expect(migration).not.toMatch(/create policy[\s\S]+?to\s+(?:anon|authenticated)/i);
    expect(migration).toMatch(/grant select, insert, update, delete on table public\.export_jobs to service_role/i);
  });
});
