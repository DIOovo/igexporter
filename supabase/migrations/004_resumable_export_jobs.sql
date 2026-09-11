-- Durable, resumable Instagram export jobs backed by the existing entitlement ledger.
-- This migration is additive and does not activate the job flow in any API route.

create table if not exists public.export_jobs (
  id uuid primary key,
  billing_subject_id uuid not null references public.billing_subjects(id),
  usage_id uuid not null unique references public.entitlement_usage(id),
  instagram_handle text not null check (
    char_length(instagram_handle) between 1 and 30
    and instagram_handle ~ '^[A-Za-z0-9._]+$'
    and instagram_handle !~ '^\.'
    and instagram_handle !~ '\.$'
  ),
  status text not null default 'ready'
    check (status in ('ready', 'running', 'completed', 'partial', 'failed', 'canceled', 'expired')),
  reserved_rows integer not null check (reserved_rows > 0),
  unique_rows integer not null default 0 check (unique_rows >= 0 and unique_rows <= reserved_rows),
  pages_fetched integer not null default 0 check (pages_fetched >= 0),
  credits_used integer not null default 0 check (credits_used >= 0),
  next_cursor text,
  has_more boolean not null default true,
  max_total_pages integer not null check (max_total_pages > 0),
  stop_reason text,
  error_code text,
  lease_token uuid,
  lease_expires_at timestamptz,
  active_expires_at timestamptz not null,
  download_expires_at timestamptz,
  last_input_cursor text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((lease_token is null) = (lease_expires_at is null)),
  check (pages_fetched <= max_total_pages),
  check (download_expires_at is null or completed_at is not null),
  check (
    (status in ('ready', 'running') and completed_at is null)
    or (status in ('completed', 'partial', 'failed', 'canceled', 'expired') and completed_at is not null)
  )
);

create unique index if not exists export_jobs_one_active_subject_unique
  on public.export_jobs (billing_subject_id)
  where status in ('ready', 'running');
create index if not exists export_jobs_expiry_idx
  on public.export_jobs (active_expires_at)
  where status in ('ready', 'running');
create index if not exists export_jobs_subject_created_idx
  on public.export_jobs (billing_subject_id, created_at desc);

create table if not exists public.export_job_rows (
  job_id uuid not null references public.export_jobs(id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  username text not null check (char_length(btrim(username)) > 0),
  username_normalized text not null check (char_length(btrim(username_normalized)) > 0),
  full_name text,
  followers_count integer check (followers_count is null or followers_count >= 0),
  profile_url text,
  avatar_url text,
  verified boolean,
  created_at timestamptz not null default now(),
  primary key (job_id, ordinal),
  unique (job_id, username_normalized)
);

create index if not exists export_job_rows_job_idx
  on public.export_job_rows (job_id, ordinal);

alter table public.export_jobs enable row level security;
alter table public.export_job_rows enable row level security;

revoke all on table public.export_jobs from public, anon, authenticated;
revoke all on table public.export_job_rows from public, anon, authenticated;
grant select, insert, update, delete on table public.export_jobs to service_role;
grant select, insert, update, delete on table public.export_job_rows to service_role;

-- A verified alias resolves to its customer's canonical ledger subject. Unverified
-- observations remain anonymous and therefore resolve to themselves.
create or replace function public.resolve_export_job_subject(p_subject_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select c.canonical_subject_id
      from public.billing_customer_subjects m
      join public.billing_customers c on c.id = m.customer_id
      where m.billing_subject_id = p_subject_id
        and m.verification_state = 'verified'
    ),
    p_subject_id
  );
$$;

create or replace function public.export_job_internal_result(
  p_job public.export_jobs,
  p_checkpoint_applied boolean default null
) returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(p_job)
    || jsonb_build_object('job_id', p_job.id, 'job_status', p_job.status)
    || case when p_checkpoint_applied is null then '{}'::jsonb
      else jsonb_build_object('checkpoint_applied', p_checkpoint_applied) end;
$$;

create or replace function public.expire_export_jobs(
  p_limit integer default 100,
  p_subject_id uuid default null
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_job public.export_jobs%rowtype;
  v_usage public.entitlement_usage%rowtype;
  v_count integer := 0;
begin
  if p_limit is null or p_limit <= 0 or p_limit > 1000 then
    raise exception 'invalid export job expiry limit';
  end if;

  for v_job in
    select j.*
    from public.export_jobs j
    join public.entitlement_usage u on u.id = j.usage_id
    where j.status in ('ready', 'running')
      and (j.active_expires_at <= now() or u.expires_at <= now())
      and (p_subject_id is null or j.billing_subject_id = p_subject_id)
    order by j.active_expires_at, j.id
    for update of j skip locked
    limit p_limit
  loop
    select * into v_usage
      from public.entitlement_usage
      where id = v_job.usage_id
      for update;
    if not found then raise exception 'export job reservation not found'; end if;

    if v_usage.status = 'reserved' then
      if v_job.unique_rows = 0 then
        update public.entitlement_usage
          set status = 'released', rows_consumed = 0, settled_at = now()
          where id = v_job.usage_id;
      else
        update public.entitlement_usage
          set status = 'committed', rows_consumed = v_job.unique_rows, settled_at = now()
          where id = v_job.usage_id;
      end if;
    elsif v_usage.status = 'committed' and v_usage.rows_consumed <> v_job.unique_rows then
      raise exception 'export job settlement conflict';
    elsif v_usage.status = 'released' and v_job.unique_rows > 0 then
      raise exception 'export job reservation was released';
    end if;

    update public.export_jobs
      set status = case when v_job.unique_rows > 0 then 'partial' else 'expired' end,
          stop_reason = 'expired',
          lease_token = null,
          lease_expires_at = null,
          download_expires_at = case when v_job.unique_rows > 0
            then now() + interval '24 hours' else null end,
          completed_at = now(),
          updated_at = now()
      where id = v_job.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.create_export_job(
  p_subject_id uuid,
  p_job_id uuid,
  p_usage_id uuid,
  p_instagram_handle text,
  p_requested_rows integer,
  p_max_total_pages integer,
  p_active_ttl_seconds integer default 3600
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_reserved integer;
  v_job public.export_jobs%rowtype;
  v_expiry timestamptz;
begin
  if p_subject_id is null or p_job_id is null or p_usage_id is null then
    raise exception 'export job identity is required';
  end if;
  if p_requested_rows is null or p_requested_rows <= 0 then
    raise exception 'invalid row reservation';
  end if;
  if p_max_total_pages is null or p_max_total_pages <= 0 then
    raise exception 'invalid maximum page count';
  end if;
  if p_active_ttl_seconds is null or p_active_ttl_seconds < 300 or p_active_ttl_seconds > 86400 then
    raise exception 'invalid active job lifetime';
  end if;
  if p_instagram_handle is null
    or char_length(p_instagram_handle) not between 1 and 30
    or p_instagram_handle !~ '^[A-Za-z0-9._]+$'
    or p_instagram_handle ~ '^\.'
    or p_instagram_handle ~ '\.$' then
    raise exception 'invalid Instagram handle';
  end if;

  -- Serialize job creation with a verified identity merge for this raw subject.
  -- Without this lock, the alias could become verified after resolution but before
  -- the canonical billing_subject row is locked.
  perform pg_advisory_xact_lock(
    hashtextextended('export-subject:' || p_subject_id::text, 0)
  );
  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  perform public.ensure_billing_subject(v_subject_id);
  perform 1 from public.billing_subjects where id = v_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  perform public.expire_export_jobs(10, v_subject_id);
  if exists (
    select 1 from public.export_jobs
    where billing_subject_id = v_subject_id and status in ('ready', 'running')
  ) then
    raise exception 'active export job already exists';
  end if;

  select r.reserved_rows
    into v_reserved
    from public.reserve_export_rows(v_subject_id, p_requested_rows, p_usage_id) r;
  if coalesce(v_reserved, 0) <= 0 then
    raise exception 'insufficient export allowance';
  end if;

  v_expiry := now() + make_interval(secs => p_active_ttl_seconds);
  update public.entitlement_usage
    set expires_at = v_expiry
    where id = p_usage_id and status = 'reserved';
  if not found then raise exception 'export job reservation not found'; end if;

  insert into public.export_jobs (
    id, billing_subject_id, usage_id, instagram_handle, reserved_rows,
    max_total_pages, active_expires_at
  ) values (
    p_job_id, v_subject_id, p_usage_id, p_instagram_handle, v_reserved,
    p_max_total_pages, v_expiry
  ) returning * into v_job;

  return public.export_job_internal_result(v_job);
end;
$$;

create or replace function public.claim_export_job_batch(
  p_job_id uuid,
  p_subject_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 75
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_job public.export_jobs%rowtype;
begin
  if p_job_id is null or p_subject_id is null or p_lease_token is null then
    raise exception 'export job claim identity is required';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 300 then
    raise exception 'invalid export job lease';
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
  if v_job.pages_fetched >= v_job.max_total_pages then
    raise exception 'export job page limit reached';
  end if;
  if v_job.lease_token is not null
    and v_job.lease_token <> p_lease_token
    and v_job.lease_expires_at > now() then
    raise exception 'export job lease is active';
  end if;

  update public.export_jobs
    set status = 'running',
        lease_token = p_lease_token,
        lease_expires_at = now() + make_interval(secs => p_lease_seconds),
        updated_at = now()
    where id = p_job_id
    returning * into v_job;

  return public.export_job_internal_result(v_job);
end;
$$;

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
  v_inserted integer := 0;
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

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    exit when v_job.unique_rows + v_inserted >= v_job.reserved_rows;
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
  end loop;

  v_expiry := now() + make_interval(secs => p_active_ttl_seconds);
  update public.entitlement_usage
    set expires_at = greatest(expires_at, v_expiry)
    where id = v_job.usage_id and status = 'reserved';
  if not found then raise exception 'export job reservation is not active'; end if;

  update public.export_jobs
    set unique_rows = unique_rows + v_inserted,
        pages_fetched = pages_fetched + 1,
        credits_used = credits_used + p_credits_used,
        last_input_cursor = p_expected_cursor,
        next_cursor = case when p_has_more then p_next_cursor else null end,
        has_more = p_has_more,
        active_expires_at = greatest(active_expires_at, v_expiry),
        updated_at = now()
    where id = v_job.id
    returning * into v_job;

  return public.export_job_internal_result(v_job, true);
end;
$$;

create or replace function public.release_export_job_batch(
  p_job_id uuid,
  p_subject_id uuid,
  p_lease_token uuid
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
begin
  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  update public.export_jobs
    set lease_token = null, lease_expires_at = null, updated_at = now()
    where id = p_job_id
      and billing_subject_id = v_subject_id
      and status in ('ready', 'running')
      and lease_token = p_lease_token;
  return found;
end;
$$;

create or replace function public.finalize_export_job(
  p_job_id uuid,
  p_subject_id uuid,
  p_status text,
  p_stop_reason text,
  p_error_code text default null,
  p_download_ttl_seconds integer default 86400
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_job public.export_jobs%rowtype;
  v_usage public.entitlement_usage%rowtype;
  v_status text;
begin
  if p_status is null or p_status not in ('completed', 'partial', 'failed') then
    raise exception 'invalid export job terminal status';
  end if;
  if p_stop_reason is null or p_stop_reason = '' then raise exception 'stop reason is required'; end if;
  if p_download_ttl_seconds is null or p_download_ttl_seconds <= 0
    or p_download_ttl_seconds > 604800 then
    raise exception 'invalid download lifetime';
  end if;

  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  select * into v_job from public.export_jobs where id = p_job_id for update;
  if not found or v_job.billing_subject_id <> v_subject_id then
    raise exception 'export job not found';
  end if;
  if v_job.status not in ('ready', 'running') then
    return public.export_job_internal_result(v_job);
  end if;

  select * into v_usage from public.entitlement_usage
    where id = v_job.usage_id for update;
  if not found then raise exception 'export job reservation not found'; end if;
  if v_usage.status = 'reserved' then
    update public.entitlement_usage
      set status = case when p_status = 'failed' and v_job.unique_rows = 0
            then 'released' else 'committed' end,
          rows_consumed = v_job.unique_rows,
          settled_at = now()
      where id = v_job.usage_id;
  elsif v_usage.status = 'released'
    and not (p_status = 'failed' and v_job.unique_rows = 0) then
    raise exception 'export job reservation was released';
  elsif v_usage.status = 'committed' and v_usage.rows_consumed <> v_job.unique_rows then
    raise exception 'export job settlement conflict';
  elsif v_usage.status not in ('committed', 'released') then
    raise exception 'export job settlement conflict';
  end if;

  v_status := case when p_status = 'failed' and v_job.unique_rows > 0
    then 'partial' else p_status end;
  update public.export_jobs
    set status = v_status,
        stop_reason = p_stop_reason,
        error_code = left(p_error_code, 100),
        lease_token = null,
        lease_expires_at = null,
        download_expires_at = case when v_job.unique_rows > 0
          then now() + make_interval(secs => p_download_ttl_seconds) else null end,
        completed_at = now(),
        updated_at = now()
    where id = v_job.id
    returning * into v_job;

  return public.export_job_internal_result(v_job);
end;
$$;

create or replace function public.cancel_export_job(
  p_job_id uuid,
  p_subject_id uuid,
  p_download_ttl_seconds integer default 86400
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_job public.export_jobs%rowtype;
  v_usage public.entitlement_usage%rowtype;
begin
  if p_download_ttl_seconds is null or p_download_ttl_seconds <= 0
    or p_download_ttl_seconds > 604800 then
    raise exception 'invalid download lifetime';
  end if;
  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  select * into v_job from public.export_jobs where id = p_job_id for update;
  if not found or v_job.billing_subject_id <> v_subject_id then
    raise exception 'export job not found';
  end if;
  if v_job.status not in ('ready', 'running') then
    return public.export_job_internal_result(v_job);
  end if;

  select * into v_usage from public.entitlement_usage
    where id = v_job.usage_id for update;
  if not found then raise exception 'export job reservation not found'; end if;
  if v_usage.status = 'reserved' then
    update public.entitlement_usage
      set status = case when v_job.unique_rows = 0 then 'released' else 'committed' end,
          rows_consumed = v_job.unique_rows,
          settled_at = now()
      where id = v_job.usage_id;
  elsif v_usage.status = 'committed' and v_usage.rows_consumed <> v_job.unique_rows then
    raise exception 'export job settlement conflict';
  elsif v_usage.status = 'released' and v_job.unique_rows > 0 then
    raise exception 'export job reservation was released';
  end if;

  update public.export_jobs
    set status = case when v_job.unique_rows = 0 then 'canceled' else 'partial' end,
        stop_reason = 'canceled',
        lease_token = null,
        lease_expires_at = null,
        download_expires_at = case when v_job.unique_rows > 0
          then now() + make_interval(secs => p_download_ttl_seconds) else null end,
        completed_at = now(),
        updated_at = now()
    where id = v_job.id
    returning * into v_job;

  return public.export_job_internal_result(v_job);
end;
$$;

-- Existing synchronous reservations retain their 15-minute behavior. Job-owned
-- reservations are finalized by the job lifecycle before balance is calculated.
create or replace function public.reserve_export_rows(p_subject_id uuid, p_requested_rows integer, p_usage_id uuid)
returns table (reserved_rows integer, remaining_rows integer)
language plpgsql security definer set search_path = public as $$
declare v_available integer; v_reserved integer;
begin
  if p_requested_rows <= 0 then raise exception 'invalid row reservation'; end if;
  perform public.ensure_billing_subject(p_subject_id);
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  perform public.expire_export_jobs(10, p_subject_id);
  update public.entitlement_usage u
    set status = 'released', rows_consumed = 0, settled_at = now()
    where u.billing_subject_id = p_subject_id and u.status = 'reserved'
      and u.expires_at <= now()
      and not exists (select 1 from public.export_jobs j where j.usage_id = u.id);
  select greatest(0,
    coalesce((select sum(rows_total) from public.entitlement_grants g
      where g.billing_subject_id = p_subject_id
        and (g.billing_period_start is null or g.billing_period_start <= now())
        and (g.billing_period_end is null or g.billing_period_end > now())), 0)
    + coalesce((select sum(rows_delta) from public.entitlement_adjustments a where a.billing_subject_id = p_subject_id), 0)
    - coalesce((select sum(case when u.status = 'reserved' then u.rows_reserved else coalesce(u.rows_consumed, 0) end)
      from public.entitlement_usage u where u.billing_subject_id = p_subject_id
        and (u.status = 'committed' or (u.status = 'reserved' and u.expires_at > now()))), 0)
  )::integer into v_available;
  v_reserved := least(v_available, p_requested_rows);
  if v_reserved <= 0 then return query select 0, 0; return; end if;
  insert into public.entitlement_usage (id, billing_subject_id, rows_reserved)
    values (p_usage_id, p_subject_id, v_reserved);
  return query select v_reserved, v_available - v_reserved;
end;
$$;

-- Replace the identity merge transaction so the job and its existing usage row
-- always move together. Two active jobs are a recoverable conflict: fail the
-- entire merge rather than choosing a reservation to discard or duplicate.
create or replace function public.merge_billing_subject(
  p_source_subject_id uuid,
  p_target_subject_id uuid
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_locked_count integer;
  v_source_customer_id uuid;
  v_target_customer_id uuid;
  v_target_canonical_subject_id uuid;
  v_source_is_canonical boolean;
  v_target_has_free boolean;
begin
  if p_source_subject_id is null or p_target_subject_id is null then
    raise exception 'billing subject is required';
  end if;
  if p_source_subject_id = p_target_subject_id then
    perform 1 from public.billing_subjects where id = p_source_subject_id for update;
    if not found then raise exception 'billing subject not found'; end if;
    return true;
  end if;

  -- create_export_job and every verified merge take this source lock before
  -- billing_subject row locks, preventing a stale alias-resolution race.
  perform pg_advisory_xact_lock(
    hashtextextended('export-subject:' || p_source_subject_id::text, 0)
  );
  perform 1 from public.billing_subjects
    where id in (p_source_subject_id, p_target_subject_id)
    order by id for update;
  get diagnostics v_locked_count = row_count;
  if v_locked_count <> 2 then raise exception 'billing subject not found'; end if;

  select customer_id into v_source_customer_id from public.billing_customer_subjects
    where billing_subject_id = p_source_subject_id;
  select customer_id into v_target_customer_id from public.billing_customer_subjects
    where billing_subject_id = p_target_subject_id;
  select exists (select 1 from public.billing_customers
    where canonical_subject_id = p_source_subject_id) into v_source_is_canonical;
  if v_source_is_canonical and v_source_customer_id is distinct from v_target_customer_id then
    raise exception 'source subject is canonical for another customer';
  end if;
  if v_source_customer_id is not null and v_target_customer_id is not null
    and v_source_customer_id <> v_target_customer_id then
    raise exception 'billing subjects belong to different customers';
  end if;
  if v_target_customer_id is null then raise exception 'merge target has no billing customer'; end if;
  select canonical_subject_id into v_target_canonical_subject_id
    from public.billing_customers where id = v_target_customer_id for update;
  if v_target_canonical_subject_id <> p_target_subject_id then
    raise exception 'target subject is not canonical';
  end if;

  perform 1 from public.export_jobs
    where billing_subject_id in (p_source_subject_id, p_target_subject_id)
    order by billing_subject_id, id for update;
  if exists (select 1 from public.export_jobs where billing_subject_id = p_source_subject_id
      and status in ('ready', 'running'))
    and exists (select 1 from public.export_jobs where billing_subject_id = p_target_subject_id
      and status in ('ready', 'running')) then
    raise exception 'both billing subjects have active export jobs';
  end if;

  if v_source_customer_id is null then
    insert into public.billing_customer_subjects
      (customer_id, billing_subject_id, verification_state, link_source, verified_at)
    values (v_target_customer_id, p_source_subject_id, 'verified', 'magic_link', now());
  else
    update public.billing_customer_subjects
      set verification_state = 'verified', link_source = 'magic_link',
        verified_at = coalesce(verified_at, now())
      where customer_id = v_target_customer_id and billing_subject_id = p_source_subject_id;
  end if;

  select exists (select 1 from public.entitlement_grants
    where billing_subject_id = p_target_subject_id and plan = 'free') into v_target_has_free;
  if v_target_has_free then
    delete from public.entitlement_grants
      where billing_subject_id = p_source_subject_id and plan = 'free';
  else
    update public.entitlement_grants set billing_subject_id = p_target_subject_id
      where billing_subject_id = p_source_subject_id and plan = 'free';
  end if;

  update public.checkout_references set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.orders set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.subscriptions set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.entitlement_grants set billing_subject_id = p_target_subject_id
    where billing_subject_id = p_source_subject_id;
  update public.entitlement_adjustments set billing_subject_id = p_target_subject_id
    where billing_subject_id = p_source_subject_id;
  update public.export_jobs set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.entitlement_usage set billing_subject_id = p_target_subject_id
    where billing_subject_id = p_source_subject_id;

  return true;
end;
$$;

-- Preserve the existing verified recovery transaction while matching the
-- advisory-before-row-lock order used by create_export_job and direct merges.
create or replace function public.verify_and_merge_billing_subject(
  p_subject_id uuid,
  p_email_identity_hmac text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_customer_id uuid;
  v_canonical_subject_id uuid;
  v_locked_count integer;
  v_mapping_customer_id uuid;
begin
  if p_subject_id is null then raise exception 'billing subject is required'; end if;
  if p_email_identity_hmac is null
    or p_email_identity_hmac !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid email identity hmac';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('export-subject:' || p_subject_id::text, 0)
  );

  select id, canonical_subject_id
    into v_customer_id, v_canonical_subject_id
    from public.billing_customers
    where email_identity_hmac = p_email_identity_hmac;
  if not found then return null; end if;

  perform 1 from public.billing_subjects
    where id in (p_subject_id, v_canonical_subject_id)
    order by id
    for update;
  get diagnostics v_locked_count = row_count;
  if v_locked_count <> (case when p_subject_id = v_canonical_subject_id then 1 else 2 end) then
    raise exception 'billing subject not found';
  end if;

  select id, canonical_subject_id
    into v_customer_id, v_canonical_subject_id
    from public.billing_customers
    where email_identity_hmac = p_email_identity_hmac
    for update;
  if not found then return null; end if;

  select customer_id into v_mapping_customer_id
    from public.billing_customer_subjects
    where billing_subject_id = p_subject_id
    for update;
  if found and v_mapping_customer_id <> v_customer_id then
    raise exception 'billing subject belongs to another customer';
  end if;

  if p_subject_id <> v_canonical_subject_id then
    if not public.merge_billing_subject(p_subject_id, v_canonical_subject_id) then
      raise exception 'billing subjects could not be merged';
    end if;
  end if;

  insert into public.billing_customer_subjects
    (customer_id, billing_subject_id, verification_state, link_source, verified_at)
  values
    (v_customer_id, p_subject_id, 'verified', 'magic_link', now())
  on conflict (billing_subject_id) do update
    set verification_state = 'verified',
        link_source = 'magic_link',
        verified_at = coalesce(public.billing_customer_subjects.verified_at, now())
    where public.billing_customer_subjects.customer_id = excluded.customer_id;
  if not found then raise exception 'billing subject belongs to another customer'; end if;

  update public.billing_identity_claims
    set status = 'verified', updated_at = now()
    where customer_id = v_customer_id
      and billing_subject_id = p_subject_id
      and status = 'pending';

  return v_canonical_subject_id;
end;
$$;

revoke all on function public.resolve_export_job_subject(uuid) from public;
revoke all on function public.export_job_internal_result(public.export_jobs,boolean) from public;
revoke all on function public.create_export_job(uuid,uuid,uuid,text,integer,integer,integer) from public;
revoke all on function public.claim_export_job_batch(uuid,uuid,uuid,integer) from public;
revoke all on function public.append_export_job_page(uuid,uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) from public;
revoke all on function public.release_export_job_batch(uuid,uuid,uuid) from public;
revoke all on function public.finalize_export_job(uuid,uuid,text,text,text,integer) from public;
revoke all on function public.cancel_export_job(uuid,uuid,integer) from public;
revoke all on function public.expire_export_jobs(integer,uuid) from public;
revoke all on function public.reserve_export_rows(uuid,integer,uuid) from public;
revoke all on function public.merge_billing_subject(uuid,uuid) from public;
revoke all on function public.verify_and_merge_billing_subject(uuid,text) from public;

revoke execute on function public.resolve_export_job_subject(uuid) from anon, authenticated;
revoke execute on function public.export_job_internal_result(public.export_jobs,boolean) from anon, authenticated;
revoke execute on function public.create_export_job(uuid,uuid,uuid,text,integer,integer,integer) from anon, authenticated;
revoke execute on function public.claim_export_job_batch(uuid,uuid,uuid,integer) from anon, authenticated;
revoke execute on function public.append_export_job_page(uuid,uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) from anon, authenticated;
revoke execute on function public.release_export_job_batch(uuid,uuid,uuid) from anon, authenticated;
revoke execute on function public.finalize_export_job(uuid,uuid,text,text,text,integer) from anon, authenticated;
revoke execute on function public.cancel_export_job(uuid,uuid,integer) from anon, authenticated;
revoke execute on function public.expire_export_jobs(integer,uuid) from anon, authenticated;
revoke execute on function public.verify_and_merge_billing_subject(uuid,text) from anon, authenticated;

grant execute on function public.resolve_export_job_subject(uuid) to service_role;
grant execute on function public.export_job_internal_result(public.export_jobs,boolean) to service_role;
grant execute on function public.create_export_job(uuid,uuid,uuid,text,integer,integer,integer) to service_role;
grant execute on function public.claim_export_job_batch(uuid,uuid,uuid,integer) to service_role;
grant execute on function public.append_export_job_page(uuid,uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) to service_role;
grant execute on function public.release_export_job_batch(uuid,uuid,uuid) to service_role;
grant execute on function public.finalize_export_job(uuid,uuid,text,text,text,integer) to service_role;
grant execute on function public.cancel_export_job(uuid,uuid,integer) to service_role;
grant execute on function public.expire_export_jobs(integer,uuid) to service_role;
grant execute on function public.reserve_export_rows(uuid,integer,uuid) to service_role;
grant execute on function public.merge_billing_subject(uuid,uuid) to service_role;
grant execute on function public.verify_and_merge_billing_subject(uuid,text) to service_role;
