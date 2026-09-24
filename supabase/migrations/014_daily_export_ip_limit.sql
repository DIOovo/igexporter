-- Enforce a privacy-preserving Free-plan limit of three successful export-job
-- creations per normalized public IP and UTC calendar day. Active paid plans
-- bypass this counter but remain subject to row entitlement and active-job
-- rules. Raw IP addresses are never persisted. The Free counter and export
-- reservation/job creation share one RPC transaction so any later failure
-- rolls the counter increment back.
begin;

create table public.daily_export_ip_usage (
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  usage_date date not null,
  export_count integer not null default 0 check (export_count between 0 and 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (ip_hash, usage_date)
);

alter table public.daily_export_ip_usage enable row level security;
revoke all on table public.daily_export_ip_usage from public, anon, authenticated;
grant select, insert, update, delete on table public.daily_export_ip_usage to service_role;

drop function public.create_export_job(uuid,uuid,uuid,text,integer,integer,integer);

create function public.create_export_job(
  p_subject_id uuid,
  p_job_id uuid,
  p_usage_id uuid,
  p_instagram_handle text,
  p_requested_rows integer,
  p_max_total_pages integer,
  p_ip_hash text,
  p_active_ttl_seconds integer default 3600
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_reserved integer;
  v_job public.export_jobs%rowtype;
  v_expiry timestamptz;
  v_usage_date date := (timezone('UTC', now()))::date;
  v_daily_count integer;
  v_is_free boolean;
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

  select not exists (
    select 1
    from public.entitlement_grants g
    where g.billing_subject_id = v_subject_id
      and g.plan in ('starter', 'scale', 'scale_pack', 'subscription', 'pro_49')
      and (g.billing_period_start is null or g.billing_period_start <= now())
      and (g.billing_period_end is null or g.billing_period_end > now())
  ) into v_is_free;

  if v_is_free then
    if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'invalid export IP hash';
    end if;

    insert into public.daily_export_ip_usage (ip_hash, usage_date, export_count)
      values (p_ip_hash, v_usage_date, 0)
      on conflict (ip_hash, usage_date) do nothing;

    select export_count into v_daily_count
      from public.daily_export_ip_usage
      where ip_hash = p_ip_hash and usage_date = v_usage_date
      for update;
    if v_daily_count >= 3 then
      raise exception 'daily export limit reached';
    end if;

    update public.daily_export_ip_usage
      set export_count = export_count + 1,
          updated_at = now()
      where ip_hash = p_ip_hash and usage_date = v_usage_date;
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

revoke all on function public.create_export_job(uuid,uuid,uuid,text,integer,integer,text,integer) from public;
revoke execute on function public.create_export_job(uuid,uuid,uuid,text,integer,integer,text,integer) from anon, authenticated;
grant execute on function public.create_export_job(uuid,uuid,uuid,text,integer,integer,text,integer) to service_role;

commit;
