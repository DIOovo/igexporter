-- Weekly Tracking opt-ins are tied to a verified billing customer.
create table public.weekly_tracking_recipients (
  customer_id uuid primary key references public.billing_customers(id) on delete cascade,
  auth_user_id uuid not null
);

create table public.weekly_tracking_checks (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null unique references public.weekly_tracking_recipients(customer_id) on delete cascade,
  target_id uuid not null references public.unfollower_targets(id) on delete cascade,
  next_run_at timestamptz not null default (now() + interval '7 days'),
  snapshot_id uuid references public.unfollower_snapshots(id) on delete set null,
  lease_token uuid,
  lease_expires_at timestamptz,
  email_attempted_at timestamptz,
  failures integer not null default 0 check (failures >= 0),
  check ((lease_token is null) = (lease_expires_at is null))
);

create index weekly_tracking_checks_due_idx on public.weekly_tracking_checks (next_run_at, id);

alter table public.weekly_tracking_recipients enable row level security;
alter table public.weekly_tracking_checks enable row level security;
revoke all on public.weekly_tracking_recipients, public.weekly_tracking_checks from public, anon, authenticated;
grant select, insert, update, delete on public.weekly_tracking_recipients, public.weekly_tracking_checks to service_role;

create function public.enable_weekly_tracking_check(p_subject_id uuid, p_snapshot_id uuid)
returns text language plpgsql security invoker set search_path = public as $$
declare
  v_subject_id uuid := public.resolve_export_job_subject(p_subject_id);
  v_customer_id uuid;
  v_target_id uuid;
  v_capacity jsonb;
  v_existing_target uuid;
begin
  select c.id into v_customer_id from public.billing_customers c
    join public.weekly_tracking_recipients r on r.customer_id = c.id
    where c.canonical_subject_id = v_subject_id;
  if not found then return 'verification_required'; end if;
  perform 1 from public.billing_subjects where id = v_subject_id for update;
  v_capacity := public.tracking_entitlement_status(v_subject_id);
  if (v_capacity->>'capacity_limit')::integer = 0 or (v_capacity->>'capacity_overage')::boolean then
    return 'paid_capacity_required';
  end if;
  select t.target_id into v_target_id
    from public.unfollower_snapshots s
    join public.tracking_subject_targets t on t.target_id = s.target_id
    where s.id = p_snapshot_id and s.status = 'complete' and t.status = 'active'
      and t.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
    for update of t;
  if not found or public.tracking_unfollower_snapshot_access_status(p_snapshot_id, v_subject_id) is distinct from 'authorized' then
    return 'baseline_required';
  end if;
  insert into public.weekly_tracking_checks (customer_id, target_id)
    values (v_customer_id, v_target_id) on conflict (customer_id) do nothing;
  select target_id into v_existing_target from public.weekly_tracking_checks where customer_id = v_customer_id;
  if v_existing_target is distinct from v_target_id then return 'already_enabled'; end if;
  return 'enabled';
end;
$$;

create function public.claim_weekly_tracking_check()
returns jsonb language sql security invoker set search_path = public as $$
  with due as (
    select id from public.weekly_tracking_checks
    where next_run_at <= now() and (lease_expires_at is null or lease_expires_at <= now())
    order by next_run_at, id for update skip locked limit 1
  ), claimed as (
    update public.weekly_tracking_checks w
    set lease_token = gen_random_uuid(), lease_expires_at = now() + interval '90 seconds'
    from due where w.id = due.id
    returning w.*
  )
  select to_jsonb(w)
    || jsonb_build_object('subject_id', c.canonical_subject_id, 'username', t.username,
      'instagram_user_id', t.instagram_user_id)
  from claimed w
    join public.billing_customers c on c.id = w.customer_id
    join public.unfollower_targets t on t.id = w.target_id;
$$;

create function public.weekly_tracking_check_can_run(p_check_id uuid, p_lease_token uuid)
returns boolean language sql stable security invoker set search_path = public as $$
  select exists (
    select 1 from public.weekly_tracking_checks w
    join public.billing_customers c on c.id = w.customer_id
    cross join lateral (select public.tracking_entitlement_status(c.canonical_subject_id) as status) e
    where w.id = p_check_id and w.lease_token = p_lease_token and w.lease_expires_at > now()
      and (e.status->>'capacity_limit')::integer > 0 and not (e.status->>'capacity_overage')::boolean
      and exists (
        select 1 from public.tracking_subject_targets t
        where t.target_id = w.target_id and t.status = 'active'
          and t.billing_subject_id in (select subject_id from public.tracking_related_subjects(c.canonical_subject_id))
      )
  );
$$;

create function public.start_weekly_tracking_snapshot(
  p_check_id uuid, p_lease_token uuid, p_snapshot_id uuid, p_instagram_user_id text, p_username text,
  p_display_name text, p_avatar_url text, p_follower_count integer, p_max_rows integer, p_max_pages integer
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_subject_id uuid;
  v_target_id uuid;
  v_existing_snapshot uuid;
  v_result jsonb;
  v_reserved integer;
  v_capacity jsonb;
begin
  select c.canonical_subject_id, w.target_id into v_subject_id, v_target_id
    from public.weekly_tracking_checks w join public.billing_customers c on c.id = w.customer_id
    where w.id = p_check_id;
  if not found then return null; end if;
  perform 1 from public.billing_subjects where id = v_subject_id for update;
  perform pg_advisory_xact_lock(hashtextextended('tracking-subject:' || v_subject_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('unfollower-target:' || btrim(p_instagram_user_id), 0));
  select capacity_reserved into v_reserved from public.tracking_subject_targets
    where target_id = v_target_id and status = 'active'
      and billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
    order by (billing_subject_id = v_subject_id) desc limit 1 for update;
  if not found then return null; end if;
  select snapshot_id into v_existing_snapshot from public.weekly_tracking_checks
    where id = p_check_id and lease_token = p_lease_token for update;
  if not found or not public.weekly_tracking_check_can_run(p_check_id, p_lease_token) then return null; end if;
  if v_existing_snapshot is not null then return v_existing_snapshot; end if;
  if not exists (select 1 from public.unfollower_targets where id = v_target_id and instagram_user_id = p_instagram_user_id) then
    return null;
  end if;
  v_capacity := public.tracking_entitlement_status(v_subject_id);
  if p_follower_count > (v_capacity->>'capacity_limit')::integer - (v_capacity->>'capacity_used')::integer + v_reserved then
    return null;
  end if;

  v_result := public.start_tracking_snapshot(v_subject_id, p_snapshot_id, p_instagram_user_id, p_username,
    p_display_name, p_avatar_url, p_follower_count, p_max_rows, p_max_pages, 3600, 24);
  v_existing_snapshot := (v_result->>'snapshot_id')::uuid;
  update public.weekly_tracking_checks set snapshot_id = v_existing_snapshot where id = p_check_id;
  return v_existing_snapshot;
end;
$$;

-- Stopping a profile also revokes its automatic schedule, even if later re-tracked.
create function public.stop_weekly_tracking_on_target_stop()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  delete from public.weekly_tracking_checks w using public.billing_customers c
    where w.target_id = new.target_id and w.customer_id = c.id
      and new.billing_subject_id in (select subject_id from public.tracking_related_subjects(c.canonical_subject_id));
  return new;
end;
$$;
create trigger tracking_target_stops_weekly_check after update of status on public.tracking_subject_targets
  for each row when (old.status = 'active' and new.status = 'stopped')
  execute function public.stop_weekly_tracking_on_target_stop();

revoke execute on function public.enable_weekly_tracking_check(uuid, uuid),
  public.claim_weekly_tracking_check(), public.weekly_tracking_check_can_run(uuid, uuid),
  public.start_weekly_tracking_snapshot(uuid, uuid, uuid, text, text, text, text, integer, integer, integer),
  public.stop_weekly_tracking_on_target_stop() from public, anon, authenticated;
grant execute on function public.enable_weekly_tracking_check(uuid, uuid),
  public.claim_weekly_tracking_check(), public.weekly_tracking_check_can_run(uuid, uuid),
  public.start_weekly_tracking_snapshot(uuid, uuid, uuid, text, text, text, text, integer, integer, integer),
  public.stop_weekly_tracking_on_target_stop() to service_role;
