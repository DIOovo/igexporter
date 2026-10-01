-- Durable, globally shared follower-list snapshots for the Unfollower Tracker.
-- Provider traversal remains resumable and is settled against the existing
-- entitlement ledger exactly once. Public browser clients never receive
-- cursors, lease tokens, usage identifiers, or billing subjects.
begin;

create table public.unfollower_targets (
  id uuid primary key default gen_random_uuid(),
  instagram_user_id text not null unique check (char_length(btrim(instagram_user_id)) > 0),
  username text not null check (char_length(btrim(username)) > 0),
  username_normalized text not null check (char_length(btrim(username_normalized)) > 0),
  display_name text,
  avatar_url text,
  is_private boolean not null default false,
  latest_profile_follower_count integer not null check (latest_profile_follower_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index unfollower_targets_username_idx
  on public.unfollower_targets (username_normalized);

create table public.unfollower_snapshots (
  id uuid primary key,
  target_id uuid not null references public.unfollower_targets(id) on delete cascade,
  usage_id uuid not null unique references public.entitlement_usage(id),
  status text not null default 'ready'
    check (status in ('ready', 'running', 'complete', 'incomplete', 'failed')),
  profile_follower_count integer not null check (profile_follower_count >= 0),
  reserved_rows integer not null check (reserved_rows > 0),
  unique_rows integer not null default 0 check (unique_rows >= 0 and unique_rows <= reserved_rows),
  provider_rows_received integer not null default 0 check (provider_rows_received >= 0),
  duplicate_rows_dropped integer not null default 0 check (duplicate_rows_dropped >= 0),
  quota_rows_skipped integer not null default 0 check (quota_rows_skipped >= 0),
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
  last_input_cursor text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((lease_token is null) = (lease_expires_at is null)),
  check (pages_fetched <= max_total_pages),
  check (
    (status in ('ready', 'running') and completed_at is null)
    or (status in ('complete', 'incomplete', 'failed') and completed_at is not null)
  )
);

create unique index unfollower_snapshots_one_active_target_idx
  on public.unfollower_snapshots (target_id)
  where status in ('ready', 'running');
create index unfollower_snapshots_target_completed_idx
  on public.unfollower_snapshots (target_id, completed_at desc)
  where status in ('complete', 'incomplete');
create index unfollower_snapshots_expiry_idx
  on public.unfollower_snapshots (active_expires_at)
  where status in ('ready', 'running');

create table public.unfollower_snapshot_members (
  snapshot_id uuid not null references public.unfollower_snapshots(id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  instagram_user_id text not null check (char_length(btrim(instagram_user_id)) > 0),
  username text not null check (char_length(btrim(username)) > 0),
  username_normalized text not null check (char_length(btrim(username_normalized)) > 0),
  full_name text,
  verified boolean,
  profile_url text,
  avatar_url text,
  created_at timestamptz not null default now(),
  primary key (snapshot_id, ordinal),
  unique (snapshot_id, instagram_user_id)
);

create index unfollower_snapshot_members_identity_idx
  on public.unfollower_snapshot_members (snapshot_id, instagram_user_id);

-- Access is attached to an entitlement usage rather than copied directly to a
-- billing subject. Canonical-subject merges already move entitlement_usage,
-- so result access follows the existing identity merge transaction.
create table public.unfollower_snapshot_access (
  snapshot_id uuid not null references public.unfollower_snapshots(id) on delete cascade,
  usage_id uuid not null unique references public.entitlement_usage(id),
  status text not null check (status in ('pending', 'authorized')),
  created_at timestamptz not null default now(),
  authorized_at timestamptz,
  primary key (snapshot_id, usage_id),
  check (
    (status = 'pending' and authorized_at is null)
    or (status = 'authorized' and authorized_at is not null)
  )
);

create index unfollower_snapshot_access_snapshot_idx
  on public.unfollower_snapshot_access (snapshot_id, status);

alter table public.unfollower_targets enable row level security;
alter table public.unfollower_snapshots enable row level security;
alter table public.unfollower_snapshot_members enable row level security;
alter table public.unfollower_snapshot_access enable row level security;
revoke all on table public.unfollower_targets from public, anon, authenticated;
revoke all on table public.unfollower_snapshots from public, anon, authenticated;
revoke all on table public.unfollower_snapshot_members from public, anon, authenticated;
revoke all on table public.unfollower_snapshot_access from public, anon, authenticated;
grant select, insert, update, delete on table public.unfollower_targets to service_role;
grant select, insert, update, delete on table public.unfollower_snapshots to service_role;
grant select, insert, update, delete on table public.unfollower_snapshot_members to service_role;
grant select, insert, update, delete on table public.unfollower_snapshot_access to service_role;

create function public.unfollower_snapshot_internal_result(
  p_snapshot public.unfollower_snapshots,
  p_start_kind text default null,
  p_checkpoint_applied boolean default null
) returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(p_snapshot)
    || jsonb_build_object('snapshot_id', p_snapshot.id, 'snapshot_status', p_snapshot.status)
    || case when p_start_kind is null then '{}'::jsonb
      else jsonb_build_object('start_kind', p_start_kind) end
    || case when p_checkpoint_applied is null then '{}'::jsonb
      else jsonb_build_object('checkpoint_applied', p_checkpoint_applied) end;
$$;

create function public.unfollower_snapshot_access_status(
  p_snapshot_id uuid,
  p_subject_id uuid
) returns text language sql stable security definer set search_path = public as $$
  select a.status
    from public.unfollower_snapshot_access a
    join public.entitlement_usage u on u.id = a.usage_id
    where a.snapshot_id = p_snapshot_id
      and u.billing_subject_id = public.resolve_export_job_subject(p_subject_id)
    order by a.authorized_at desc nulls last, a.created_at desc
    limit 1;
$$;

create function public.expire_unfollower_snapshots(
  p_target_id uuid default null,
  p_limit integer default 100
) returns integer language plpgsql security definer set search_path = public as $$
declare
  v_snapshot public.unfollower_snapshots%rowtype;
  v_count integer := 0;
begin
  if p_limit is null or p_limit <= 0 or p_limit > 1000 then
    raise exception 'invalid unfollower snapshot expiry limit';
  end if;
  for v_snapshot in
    select s.* from public.unfollower_snapshots s
    where s.status in ('ready', 'running')
      and s.active_expires_at <= now()
      and (p_target_id is null or s.target_id = p_target_id)
    order by s.active_expires_at, s.id
    for update skip locked limit p_limit
  loop
    update public.entitlement_usage
      set status = 'released',
          rows_consumed = 0,
          settled_at = now()
      where id = v_snapshot.usage_id and status = 'reserved';
    delete from public.unfollower_snapshot_members where snapshot_id = v_snapshot.id;
    delete from public.unfollower_snapshot_access where snapshot_id = v_snapshot.id;
    update public.unfollower_snapshots
      set status = case when v_snapshot.unique_rows > 0 then 'incomplete' else 'failed' end,
          stop_reason = 'expired', error_code = 'SNAPSHOT_EXPIRED',
          lease_token = null, lease_expires_at = null,
          completed_at = now(), updated_at = now()
      where id = v_snapshot.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function public.start_unfollower_snapshot(
  p_subject_id uuid,
  p_snapshot_id uuid,
  p_usage_id uuid,
  p_instagram_user_id text,
  p_username text,
  p_display_name text,
  p_avatar_url text,
  p_profile_follower_count integer,
  p_requested_rows integer,
  p_supported_snapshot_rows integer,
  p_max_total_pages integer,
  p_active_ttl_seconds integer default 3600,
  p_refresh_hours integer default 24
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_target public.unfollower_targets%rowtype;
  v_snapshot public.unfollower_snapshots%rowtype;
  v_reserved integer;
  v_remaining integer;
  v_expiry timestamptz;
  v_access_status text;
begin
  if p_subject_id is null or p_snapshot_id is null or p_usage_id is null then
    raise exception 'unfollower snapshot identity is required';
  end if;
  if coalesce(btrim(p_instagram_user_id), '') = '' or coalesce(btrim(p_username), '') = '' then
    raise exception 'Instagram identity is required';
  end if;
  if p_profile_follower_count is null or p_profile_follower_count < 0
    or p_requested_rows is null or p_requested_rows <= 0
    or p_supported_snapshot_rows is null or p_supported_snapshot_rows <= 0
    or p_max_total_pages is null or p_max_total_pages <= 0 then
    raise exception 'invalid unfollower snapshot limits';
  end if;
  if p_active_ttl_seconds not between 300 and 86400 or p_refresh_hours not between 1 and 168 then
    raise exception 'invalid unfollower snapshot lifetime';
  end if;

  -- Every start request contributes to bounded, idempotent stale-job cleanup.
  perform public.expire_unfollower_snapshots(null, 10);
  perform pg_advisory_xact_lock(hashtextextended('unfollower-target:' || btrim(p_instagram_user_id), 0));
  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  perform public.ensure_billing_subject(v_subject_id);
  perform 1 from public.billing_subjects where id = v_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  insert into public.unfollower_targets (
    instagram_user_id, username, username_normalized, display_name, avatar_url,
    is_private, latest_profile_follower_count
  ) values (
    btrim(p_instagram_user_id), btrim(p_username), lower(btrim(p_username)),
    nullif(btrim(p_display_name), ''), nullif(btrim(p_avatar_url), ''), false,
    p_profile_follower_count
  ) on conflict (instagram_user_id) do update set
    username = excluded.username,
    username_normalized = excluded.username_normalized,
    display_name = coalesce(excluded.display_name, unfollower_targets.display_name),
    avatar_url = coalesce(excluded.avatar_url, unfollower_targets.avatar_url),
    is_private = false,
    latest_profile_follower_count = excluded.latest_profile_follower_count,
    updated_at = now()
  returning * into v_target;

  perform public.expire_unfollower_snapshots(v_target.id, 10);

  select * into v_snapshot from public.unfollower_snapshots
    where target_id = v_target.id
      and status in ('complete', 'incomplete')
      and completed_at > now() - make_interval(hours => p_refresh_hours)
    order by completed_at desc limit 1;
  if found then
    if v_snapshot.status = 'incomplete' then
      return public.unfollower_snapshot_internal_result(v_snapshot, 'unavailable');
    end if;
    select a.status into v_access_status
      from public.unfollower_snapshot_access a
      join public.entitlement_usage u on u.id = a.usage_id
      where a.snapshot_id = v_snapshot.id and u.billing_subject_id = v_subject_id
      order by a.authorized_at desc nulls last limit 1;
    if v_access_status = 'authorized' then
      return public.unfollower_snapshot_internal_result(v_snapshot, 'reused');
    end if;
    select r.reserved_rows, r.remaining_rows into v_reserved, v_remaining
      from public.reserve_export_rows(v_subject_id, greatest(v_snapshot.unique_rows, 1), p_usage_id) r;
    if coalesce(v_reserved, 0) < greatest(v_snapshot.unique_rows, 1) then
      if coalesce(v_reserved, 0) > 0 then perform public.release_export_rows(p_usage_id); end if;
      raise exception 'insufficient snapshot allowance';
    end if;
    if not public.settle_export_rows(p_usage_id, v_snapshot.unique_rows) then
      raise exception 'snapshot access allowance could not be settled';
    end if;
    insert into public.unfollower_snapshot_access(snapshot_id, usage_id, status, authorized_at)
      values (v_snapshot.id, p_usage_id, 'authorized', now());
    return public.unfollower_snapshot_internal_result(v_snapshot, 'reused');
  end if;

  select * into v_snapshot from public.unfollower_snapshots
    where target_id = v_target.id and status in ('ready', 'running')
    order by created_at desc limit 1;
  if found then
    select a.status into v_access_status
      from public.unfollower_snapshot_access a
      join public.entitlement_usage u on u.id = a.usage_id
      where a.snapshot_id = v_snapshot.id and u.billing_subject_id = v_subject_id
      order by a.created_at desc limit 1;
    return public.unfollower_snapshot_internal_result(
      v_snapshot,
      case when v_access_status in ('pending', 'authorized') then 'active' else 'shared_active' end
    );
  end if;

  if p_profile_follower_count > p_supported_snapshot_rows then
    raise exception 'unfollower snapshot exceeds supported capacity';
  end if;

  select r.reserved_rows, r.remaining_rows into v_reserved, v_remaining
    from public.reserve_export_rows(v_subject_id, p_requested_rows, p_usage_id) r;
  if coalesce(v_reserved, 0) < p_requested_rows then
    if coalesce(v_reserved, 0) > 0 then perform public.release_export_rows(p_usage_id); end if;
    raise exception 'insufficient snapshot allowance';
  end if;

  v_expiry := now() + make_interval(secs => p_active_ttl_seconds);
  update public.entitlement_usage set expires_at = v_expiry
    where id = p_usage_id and status = 'reserved';
  if not found then raise exception 'unfollower snapshot reservation not found'; end if;

  insert into public.unfollower_snapshots (
    id, target_id, usage_id, profile_follower_count, reserved_rows,
    max_total_pages, active_expires_at
  ) values (
    p_snapshot_id, v_target.id, p_usage_id, p_profile_follower_count, v_reserved,
    p_max_total_pages, v_expiry
  ) returning * into v_snapshot;
  insert into public.unfollower_snapshot_access(snapshot_id, usage_id, status)
    values (v_snapshot.id, p_usage_id, 'pending');
  return public.unfollower_snapshot_internal_result(v_snapshot, 'created');
end;
$$;

create function public.claim_unfollower_snapshot_batch(
  p_snapshot_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 75
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_snapshot public.unfollower_snapshots%rowtype;
begin
  if p_snapshot_id is null or p_lease_token is null or p_lease_seconds not between 30 and 300 then
    raise exception 'invalid unfollower snapshot claim';
  end if;
  select * into v_snapshot from public.unfollower_snapshots where id = p_snapshot_id for update;
  if not found then raise exception 'unfollower snapshot not found'; end if;
  if v_snapshot.status not in ('ready', 'running') then return public.unfollower_snapshot_internal_result(v_snapshot); end if;
  if v_snapshot.active_expires_at <= now() then raise exception 'unfollower snapshot expired'; end if;
  if v_snapshot.lease_token is not null and v_snapshot.lease_token <> p_lease_token
    and v_snapshot.lease_expires_at > now() then raise exception 'unfollower snapshot lease is active'; end if;
  update public.unfollower_snapshots set status = 'running', lease_token = p_lease_token,
    lease_expires_at = now() + make_interval(secs => p_lease_seconds), updated_at = now()
    where id = p_snapshot_id returning * into v_snapshot;
  return public.unfollower_snapshot_internal_result(v_snapshot);
end;
$$;

create function public.append_unfollower_snapshot_page(
  p_snapshot_id uuid,
  p_lease_token uuid,
  p_expected_page integer,
  p_expected_cursor text,
  p_next_cursor text,
  p_has_more boolean,
  p_page_size integer,
  p_credits_used integer,
  p_rows jsonb,
  p_active_ttl_seconds integer default 3600
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_snapshot public.unfollower_snapshots%rowtype;
  v_row jsonb;
  v_provider_items integer;
  v_processed integer := 0;
  v_inserted integer := 0;
  v_duplicates integer := 0;
  v_quota_skipped integer := 0;
  v_affected integer;
  v_identity text;
  v_username text;
  v_expiry timestamptz;
begin
  if p_snapshot_id is null or p_lease_token is null or p_expected_page <= 0
    or p_page_size <= 0 or p_credits_used < 0 or p_has_more is null
    or p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid unfollower snapshot checkpoint';
  end if;
  if p_has_more and coalesce(p_next_cursor, '') = '' then raise exception 'next cursor is required'; end if;

  select * into v_snapshot from public.unfollower_snapshots where id = p_snapshot_id for update;
  if not found or v_snapshot.status not in ('ready', 'running') then raise exception 'unfollower snapshot is not active'; end if;
  if v_snapshot.lease_token is distinct from p_lease_token or v_snapshot.lease_expires_at <= now() then
    raise exception 'unfollower snapshot lease is not current';
  end if;
  if p_expected_page = v_snapshot.pages_fetched
    and v_snapshot.last_input_cursor is not distinct from p_expected_cursor then
    return public.unfollower_snapshot_internal_result(v_snapshot, null, false);
  end if;
  if p_expected_page <> v_snapshot.pages_fetched + 1
    or v_snapshot.next_cursor is distinct from p_expected_cursor then
    raise exception 'unfollower snapshot checkpoint conflict';
  end if;
  if v_snapshot.pages_fetched >= v_snapshot.max_total_pages then raise exception 'unfollower snapshot page limit reached'; end if;

  v_provider_items := jsonb_array_length(p_rows);
  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    exit when v_snapshot.unique_rows + v_inserted >= v_snapshot.reserved_rows;
    v_processed := v_processed + 1;
    v_identity := btrim(v_row ->> 'instagram_user_id');
    v_username := btrim(v_row ->> 'username');
    if coalesce(v_identity, '') = '' or coalesce(v_username, '') = '' then
      raise exception 'stable Instagram follower identity is required';
    end if;
    insert into public.unfollower_snapshot_members (
      snapshot_id, ordinal, instagram_user_id, username, username_normalized,
      full_name, verified, profile_url, avatar_url
    ) values (
      v_snapshot.id, v_snapshot.unique_rows + v_inserted, v_identity, v_username,
      lower(v_username), nullif(v_row ->> 'full_name', ''),
      case when jsonb_typeof(v_row -> 'verified') = 'boolean' then (v_row ->> 'verified')::boolean else null end,
      nullif(v_row ->> 'profile_url', ''), nullif(v_row ->> 'avatar_url', '')
    ) on conflict do nothing;
    get diagnostics v_affected = row_count;
    v_inserted := v_inserted + v_affected;
    if v_affected = 0 then v_duplicates := v_duplicates + 1; end if;
  end loop;
  v_quota_skipped := v_provider_items - v_processed;
  v_expiry := now() + make_interval(secs => p_active_ttl_seconds);
  update public.entitlement_usage set expires_at = greatest(expires_at, v_expiry)
    where id = v_snapshot.usage_id and status = 'reserved';
  if not found then raise exception 'unfollower snapshot reservation is not active'; end if;
  update public.unfollower_snapshots set
    provider_rows_received = provider_rows_received + v_provider_items,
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
    where id = v_snapshot.id returning * into v_snapshot;
  return public.unfollower_snapshot_internal_result(v_snapshot, null, true);
end;
$$;

create function public.release_unfollower_snapshot_batch(
  p_snapshot_id uuid, p_lease_token uuid
) returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.unfollower_snapshots set lease_token = null, lease_expires_at = null, updated_at = now()
    where id = p_snapshot_id and status in ('ready', 'running') and lease_token = p_lease_token;
  return found;
end;
$$;

create function public.finalize_unfollower_snapshot(
  p_snapshot_id uuid,
  p_status text,
  p_stop_reason text,
  p_error_code text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_snapshot public.unfollower_snapshots%rowtype;
  v_usage public.entitlement_usage%rowtype;
  v_status text;
  v_stop_reason text;
begin
  if p_status not in ('complete', 'incomplete', 'failed') or coalesce(p_stop_reason, '') = '' then
    raise exception 'invalid unfollower snapshot finalization';
  end if;
  select * into v_snapshot from public.unfollower_snapshots where id = p_snapshot_id for update;
  if not found then raise exception 'unfollower snapshot not found'; end if;
  if v_snapshot.status not in ('ready', 'running') then return public.unfollower_snapshot_internal_result(v_snapshot); end if;
  select * into v_usage from public.entitlement_usage where id = v_snapshot.usage_id for update;
  if not found then raise exception 'unfollower snapshot reservation not found'; end if;
  v_status := case
    when p_status = 'complete' and (
      v_snapshot.has_more
      or v_snapshot.unique_rows < v_snapshot.profile_follower_count
      or v_snapshot.quota_rows_skipped > 0
    ) then 'incomplete'
    when p_status = 'failed' and v_snapshot.unique_rows > 0 then 'incomplete'
    else p_status
  end;
  v_stop_reason := case
    when p_status = 'complete' and v_snapshot.quota_rows_skipped > 0 then 'quota_rows_skipped'
    when p_status = 'complete' and v_status = 'incomplete' then 'coverage_shortfall'
    else p_stop_reason
  end;
  if v_status = 'complete' then
    if v_usage.status = 'reserved' then
      update public.entitlement_usage set status = 'committed',
        rows_consumed = v_snapshot.unique_rows, settled_at = now()
        where id = v_snapshot.usage_id;
    elsif v_usage.status = 'committed' and v_usage.rows_consumed <> v_snapshot.unique_rows then
      raise exception 'unfollower snapshot settlement conflict';
    elsif v_usage.status = 'released' then
      raise exception 'unfollower snapshot reservation was released';
    end if;
    update public.unfollower_snapshot_access set status = 'authorized', authorized_at = coalesce(authorized_at, now())
      where snapshot_id = v_snapshot.id and usage_id = v_snapshot.usage_id;
  else
    update public.entitlement_usage set status = 'released', rows_consumed = 0, settled_at = now()
      where id = v_snapshot.usage_id and status = 'reserved';
    delete from public.unfollower_snapshot_members where snapshot_id = v_snapshot.id;
    delete from public.unfollower_snapshot_access where snapshot_id = v_snapshot.id;
  end if;
  update public.unfollower_snapshots set status = v_status, stop_reason = v_stop_reason,
    error_code = left(p_error_code, 100), lease_token = null, lease_expires_at = null,
    completed_at = now(), updated_at = now()
    where id = p_snapshot_id returning * into v_snapshot;
  return public.unfollower_snapshot_internal_result(v_snapshot);
end;
$$;

revoke all on function public.unfollower_snapshot_internal_result(public.unfollower_snapshots,text,boolean) from public, anon, authenticated;
revoke all on function public.unfollower_snapshot_access_status(uuid,uuid) from public, anon, authenticated;
revoke all on function public.expire_unfollower_snapshots(uuid,integer) from public, anon, authenticated;
revoke all on function public.start_unfollower_snapshot(uuid,uuid,uuid,text,text,text,text,integer,integer,integer,integer,integer,integer) from public, anon, authenticated;
revoke all on function public.claim_unfollower_snapshot_batch(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.append_unfollower_snapshot_page(uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) from public, anon, authenticated;
revoke all on function public.release_unfollower_snapshot_batch(uuid,uuid) from public, anon, authenticated;
revoke all on function public.finalize_unfollower_snapshot(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.expire_unfollower_snapshots(uuid,integer) to service_role;
grant execute on function public.unfollower_snapshot_access_status(uuid,uuid) to service_role;
grant execute on function public.start_unfollower_snapshot(uuid,uuid,uuid,text,text,text,text,integer,integer,integer,integer,integer,integer) to service_role;
grant execute on function public.claim_unfollower_snapshot_batch(uuid,uuid,integer) to service_role;
grant execute on function public.append_unfollower_snapshot_page(uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) to service_role;
grant execute on function public.release_unfollower_snapshot_batch(uuid,uuid) to service_role;
grant execute on function public.finalize_unfollower_snapshot(uuid,text,text,text) to service_role;

commit;
