-- Additive checkpoint diagnostics. Existing jobs start at zero; historical
-- checkpoints are not reconstructed. New counters cover checkpoints after 005.
begin;

alter table public.export_jobs
  add column provider_rows_received integer not null default 0 check (provider_rows_received >= 0),
  add column duplicate_rows_dropped integer not null default 0 check (duplicate_rows_dropped >= 0),
  add column quota_rows_skipped integer not null default 0 check (quota_rows_skipped >= 0);

create table public.export_job_page_diagnostics (
  job_id uuid not null references public.export_jobs(id) on delete cascade,
  page_number integer not null check (page_number > 0),
  provider_items_count integer not null check (provider_items_count >= 0),
  reported_page_size integer not null check (reported_page_size >= 0),
  inserted_unique_rows integer not null check (inserted_unique_rows >= 0),
  duplicate_rows_dropped integer not null check (duplicate_rows_dropped >= 0),
  quota_rows_skipped integer not null check (quota_rows_skipped >= 0),
  credits_used integer not null check (credits_used >= 0),
  has_more boolean not null,
  created_at timestamptz not null default now(),
  primary key (job_id, page_number),
  check (provider_items_count = inserted_unique_rows + duplicate_rows_dropped + quota_rows_skipped)
);

alter table public.export_job_page_diagnostics enable row level security;
revoke all on table public.export_job_page_diagnostics from public, anon, authenticated;
grant select, insert, update, delete on table public.export_job_page_diagnostics to service_role;

create or replace function public.append_export_job_page(
  p_job_id uuid,
  p_subject_id uuid,
  p_lease_token uuid,
  p_expected_page integer,
  p_expected_cursor text,
  p_next_cursor text,
  p_has_more boolean,
  p_page_size integer,
  p_credits_used integer,
  p_rows jsonb,
  p_active_ttl_seconds integer default 3600
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_job public.export_jobs%rowtype;
  v_usage public.entitlement_usage%rowtype;
  v_row jsonb;
  v_username text;
  v_provider_items integer;
  v_processed integer := 0;
  v_inserted integer := 0;
  v_duplicates integer := 0;
  v_quota_skipped integer := 0;
  v_affected integer;
  v_expiry timestamptz;
begin
  if p_job_id is null or p_subject_id is null or p_lease_token is null then
    raise exception 'export job checkpoint identity is required';
  end if;
  if p_expected_page is null or p_expected_page <= 0
    or p_page_size is null or p_page_size <= 0
    or p_credits_used is null or p_credits_used < 0 then
    raise exception 'invalid export job checkpoint';
  end if;
  if p_active_ttl_seconds is null or p_active_ttl_seconds < 300 or p_active_ttl_seconds > 86400 then
    raise exception 'invalid active job lifetime';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid export job rows';
  end if;
  if p_has_more is null then raise exception 'pagination state is required'; end if;
  if p_has_more and (p_next_cursor is null or p_next_cursor = '') then
    raise exception 'next cursor is required';
  end if;

  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  select * into v_job from public.export_jobs where id = p_job_id for update;
  if not found or v_job.billing_subject_id <> v_subject_id then
    raise exception 'export job not found';
  end if;
  if v_job.status not in ('ready', 'running') then
    raise exception 'export job is not active';
  end if;
  if v_job.active_expires_at <= now() then raise exception 'export job expired'; end if;
  if v_job.lease_token is distinct from p_lease_token or v_job.lease_expires_at <= now() then
    raise exception 'export job lease is not current';
  end if;

  -- A lost HTTP response may replay the most recently committed checkpoint.
  -- Return the current state without inserting rows or charging page/credit counters.
  if p_expected_page = v_job.pages_fetched
    and v_job.last_input_cursor is not distinct from p_expected_cursor then
    return public.export_job_internal_result(v_job, false);
  end if;

  if p_expected_page <> v_job.pages_fetched + 1
    or v_job.next_cursor is distinct from p_expected_cursor then
    raise exception 'export job checkpoint conflict';
  end if;
  if v_job.pages_fetched >= v_job.max_total_pages then
    raise exception 'export job page limit reached';
  end if;

  select * into v_usage from public.entitlement_usage
    where id = v_job.usage_id for update;
  if not found
    or v_usage.billing_subject_id <> v_job.billing_subject_id
    or v_usage.status <> 'reserved' then
    raise exception 'export job reservation is not active';
  end if;

  v_provider_items := jsonb_array_length(p_rows);

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    exit when v_job.unique_rows + v_inserted >= v_job.reserved_rows;
    v_processed := v_processed + 1;
    v_username := btrim(v_row ->> 'username');
    if v_username is null or v_username = '' then
      raise exception 'invalid export follower row';
    end if;
    insert into public.export_job_rows (
      job_id, ordinal, username, username_normalized, full_name,
      followers_count, profile_url, avatar_url, verified
    ) values (
      v_job.id,
      v_job.unique_rows + v_inserted,
      v_username,
      lower(v_username),
      nullif(v_row ->> 'full_name', ''),
      case when jsonb_typeof(v_row -> 'followers_count') = 'number'
        then (v_row ->> 'followers_count')::integer else null end,
      nullif(v_row ->> 'profile_url', ''),
      nullif(v_row ->> 'avatar_url', ''),
      case when jsonb_typeof(v_row -> 'verified') = 'boolean'
        then (v_row ->> 'verified')::boolean else null end
    ) on conflict do nothing;
    get diagnostics v_affected = row_count;
    v_inserted := v_inserted + v_affected;
    if v_affected = 0 then v_duplicates := v_duplicates + 1; end if;
  end loop;

  v_quota_skipped := v_provider_items - v_processed;

  v_expiry := now() + make_interval(secs => p_active_ttl_seconds);
  update public.entitlement_usage
    set expires_at = greatest(expires_at, v_expiry)
    where id = v_job.usage_id and status = 'reserved';
  if not found then raise exception 'export job reservation is not active'; end if;

  update public.export_jobs
    set provider_rows_received = provider_rows_received + v_provider_items,
        duplicate_rows_dropped = duplicate_rows_dropped + v_duplicates,
        quota_rows_skipped = quota_rows_skipped + v_quota_skipped,
        unique_rows = unique_rows + v_inserted,
        pages_fetched = pages_fetched + 1,
        credits_used = credits_used + p_credits_used,
        last_input_cursor = p_expected_cursor,
        next_cursor = case when p_has_more then p_next_cursor else null end,
        has_more = p_has_more,
        active_expires_at = greatest(active_expires_at, v_expiry),
        updated_at = now()
    where id = v_job.id
    returning * into v_job;

  insert into public.export_job_page_diagnostics (
    job_id, page_number, provider_items_count, reported_page_size,
    inserted_unique_rows, duplicate_rows_dropped, quota_rows_skipped,
    credits_used, has_more
  ) values (
    v_job.id, p_expected_page, v_provider_items, p_page_size,
    v_inserted, v_duplicates, v_quota_skipped, p_credits_used, p_has_more
  );

  return public.export_job_internal_result(v_job, true);
end;
$$;

commit;

