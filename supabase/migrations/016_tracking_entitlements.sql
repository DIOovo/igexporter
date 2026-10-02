-- Independent monitored-follower capacity for identity-level Tracking.
-- Expand-only: every 015 column and RPC remains available to the previous app
-- deployment during a database-first rollout.
begin;

alter table public.checkout_references drop constraint checkout_references_product_key_check;
alter table public.checkout_references add constraint checkout_references_product_key_check
  check (product_key in ('starter','scale','scale_pack','subscription','pro_49','test',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));
alter table public.orders drop constraint orders_product_key_check;
alter table public.orders add constraint orders_product_key_check
  check (product_key in ('starter','scale','scale_pack','subscription','pro_49',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));
alter table public.orders drop constraint orders_billing_type_check;
alter table public.orders add constraint orders_billing_type_check
  check (billing_type in ('one_time','weekly','monthly','yearly'));
alter table public.subscriptions drop constraint subscriptions_product_key_check;
alter table public.subscriptions add constraint subscriptions_product_key_check
  check (product_key in ('subscription','pro_49','tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));

create table public.tracking_entitlements (
  id uuid primary key default gen_random_uuid(),
  billing_subject_id uuid not null references public.billing_subjects(id),
  plan text not null check (plan in ('tracking_weekly','tracking_pro','tracking_plus','tracking_yearly')),
  status text not null check (status in ('active','canceling','canceled','past_due','expired')),
  capacity_limit integer not null check (capacity_limit in (4000,5000,10000)),
  billing_period text not null check (billing_period in ('weekly','monthly','yearly')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  source text not null check (source in ('waffo','support','admin')),
  provider text,
  provider_subscription_id text,
  provider_entitlement_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, provider_entitlement_key),
  check ((current_period_start is null) = (current_period_end is null)),
  check (current_period_end is null or current_period_end > current_period_start),
  check (source <> 'waffo' or (provider = 'waffo' and provider_subscription_id is not null))
);

create index tracking_entitlements_subject_status_idx
  on public.tracking_entitlements (billing_subject_id, status, current_period_end desc);
create unique index tracking_entitlements_waffo_subscription_period_idx
  on public.tracking_entitlements (provider, provider_subscription_id, current_period_start)
  where provider = 'waffo';

create table public.tracking_subject_targets (
  id uuid primary key default gen_random_uuid(),
  billing_subject_id uuid not null references public.billing_subjects(id),
  target_id uuid not null references public.unfollower_targets(id) on delete restrict,
  capacity_reserved integer not null check (capacity_reserved >= 0),
  status text not null default 'active' check (status in ('active','stopped')),
  capacity_overage boolean not null default false,
  started_at timestamptz not null default now(),
  stopped_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (billing_subject_id, target_id),
  check ((status = 'active' and stopped_at is null) or (status = 'stopped' and stopped_at is not null))
);

create index tracking_subject_targets_active_subject_idx
  on public.tracking_subject_targets (billing_subject_id, updated_at desc)
  where status = 'active';
create index tracking_subject_targets_active_target_idx
  on public.tracking_subject_targets (target_id)
  where status = 'active';

-- New Tracking snapshots do not own an Export usage. Existing 015 rows keep it.
alter table public.unfollower_snapshots alter column usage_id drop not null;
alter table public.unfollower_snapshots
  add column tracking_subject_target_id uuid references public.tracking_subject_targets(id) on delete restrict;
alter table public.unfollower_snapshot_access add column id uuid default gen_random_uuid();
alter table public.unfollower_snapshot_access drop constraint unfollower_snapshot_access_pkey;
alter table public.unfollower_snapshot_access alter column id set not null;
alter table public.unfollower_snapshot_access add primary key (id);
alter table public.unfollower_snapshot_access alter column usage_id drop not null;
alter table public.unfollower_snapshot_access
  add column billing_subject_id uuid references public.billing_subjects(id),
  add column tracking_subject_target_id uuid references public.tracking_subject_targets(id) on delete restrict;
alter table public.unfollower_snapshot_access
  add constraint unfollower_snapshot_access_authority_check
  check (usage_id is not null or (billing_subject_id is not null and tracking_subject_target_id is not null));
create unique index unfollower_snapshot_access_tracking_subject_idx
  on public.unfollower_snapshot_access (snapshot_id, billing_subject_id)
  where billing_subject_id is not null;
create unique index unfollower_snapshot_access_legacy_usage_idx
  on public.unfollower_snapshot_access (snapshot_id, usage_id)
  where usage_id is not null;

alter table public.tracking_entitlements enable row level security;
alter table public.tracking_subject_targets enable row level security;
revoke all on public.tracking_entitlements, public.tracking_subject_targets from public, anon, authenticated;
grant select, insert, update, delete on public.tracking_entitlements, public.tracking_subject_targets to service_role;

create function public.tracking_related_subjects(p_subject_id uuid)
returns table(subject_id uuid)
language sql stable security definer set search_path = public as $$
  with canonical as (
    select public.resolve_export_job_subject(p_subject_id) id
  ), customer as (
    select c.id
      from public.billing_customers c, canonical x
      where c.canonical_subject_id = x.id
  )
  select id from canonical
  union
  select s.billing_subject_id
    from public.billing_customer_subjects s
    join customer c on c.id = s.customer_id
    where s.verification_state = 'verified';
$$;

-- Recovery marks a browser subject verified before the existing merge RPC
-- finishes. Consolidate Tracking ownership at that verified boundary without
-- changing the established Export merge function from migrations 001-015.
create function public.merge_tracking_identity_on_verification()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_canonical uuid; v_source public.tracking_subject_targets%rowtype; v_target public.tracking_subject_targets%rowtype;
begin
  if new.verification_state <> 'verified' then return new; end if;
  select canonical_subject_id into v_canonical from public.billing_customers where id=new.customer_id;
  if v_canonical is null or new.billing_subject_id=v_canonical then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('tracking-subject:'||new.billing_subject_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('tracking-subject:'||v_canonical::text,0));
  update public.tracking_entitlements set billing_subject_id=v_canonical,updated_at=now()
    where billing_subject_id=new.billing_subject_id;
  for v_source in select * from public.tracking_subject_targets where billing_subject_id=new.billing_subject_id for update loop
    select * into v_target from public.tracking_subject_targets
      where billing_subject_id=v_canonical and target_id=v_source.target_id for update;
    if found then
      delete from public.unfollower_snapshot_access a where a.tracking_subject_target_id=v_source.id
        and exists(select 1 from public.unfollower_snapshot_access x where x.snapshot_id=a.snapshot_id and x.billing_subject_id=v_canonical);
      update public.unfollower_snapshot_access set tracking_subject_target_id=v_target.id,billing_subject_id=v_canonical
        where tracking_subject_target_id=v_source.id;
      update public.unfollower_snapshots set tracking_subject_target_id=v_target.id where tracking_subject_target_id=v_source.id;
      update public.tracking_subject_targets set
        capacity_reserved=greatest(capacity_reserved,v_source.capacity_reserved),
        status=case when status='active' or v_source.status='active' then 'active' else 'stopped' end,
        stopped_at=case when status='active' or v_source.status='active' then null else greatest(stopped_at,v_source.stopped_at) end,
        capacity_overage=capacity_overage or v_source.capacity_overage,updated_at=now()
        where id=v_target.id;
      delete from public.tracking_subject_targets where id=v_source.id;
    else
      update public.tracking_subject_targets set billing_subject_id=v_canonical,updated_at=now() where id=v_source.id;
      update public.unfollower_snapshot_access set billing_subject_id=v_canonical where tracking_subject_target_id=v_source.id;
    end if;
  end loop;
  return new;
end;
$$;

create trigger billing_customer_subjects_merge_tracking
after insert or update of verification_state on public.billing_customer_subjects
for each row execute function public.merge_tracking_identity_on_verification();

create function public.tracking_entitlement_status(p_subject_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  with eligible as (
    select e.* from public.tracking_entitlements e
    where e.billing_subject_id in (select subject_id from public.tracking_related_subjects(p_subject_id))
      and e.status in ('active','canceling')
      and (e.current_period_start is null or e.current_period_start <= now())
      and (e.current_period_end is null or e.current_period_end > now())
    order by e.capacity_limit desc, e.current_period_end desc nulls first, e.created_at desc
    limit 1
  ), used as (
    select coalesce(sum(t.capacity_reserved),0)::integer value
      from public.tracking_subject_targets t
      where t.billing_subject_id in (select subject_id from public.tracking_related_subjects(p_subject_id))
        and t.status = 'active'
  )
  select jsonb_build_object(
    'plan', coalesce((select plan from eligible), 'tracking_free'),
    'status', (select status from eligible),
    'capacity_limit', coalesce((select capacity_limit from eligible), 0),
    'capacity_used', (select value from used),
    'capacity_overage', (select value from used) > coalesce((select capacity_limit from eligible), 0),
    'current_period_end', (select current_period_end from eligible)
  );
$$;

create function public.grant_tracking_entitlement(
  p_subject_id uuid,
  p_plan text,
  p_status text,
  p_capacity_limit integer,
  p_billing_period text,
  p_source text,
  p_provider_entitlement_key text,
  p_provider_subscription_id text default null,
  p_period_start timestamptz default null,
  p_period_end timestamptz default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_existing public.tracking_entitlements%rowtype;
begin
  perform public.ensure_billing_subject(p_subject_id);
  insert into public.tracking_entitlements (
    billing_subject_id,plan,status,capacity_limit,billing_period,current_period_start,current_period_end,
    source,provider,provider_subscription_id,provider_entitlement_key
  ) values (
    p_subject_id,p_plan,p_status,p_capacity_limit,p_billing_period,p_period_start,p_period_end,
    p_source,case when p_source='waffo' then 'waffo' else null end,p_provider_subscription_id,p_provider_entitlement_key
  ) on conflict (source,provider_entitlement_key) do update set
    plan=excluded.plan,status=excluded.status,capacity_limit=excluded.capacity_limit,
    billing_period=excluded.billing_period,current_period_start=excluded.current_period_start,
    current_period_end=excluded.current_period_end,provider=excluded.provider,
    provider_subscription_id=excluded.provider_subscription_id,updated_at=now()
  returning * into v_existing;
  if v_existing.billing_subject_id <> p_subject_id
    or v_existing.provider_subscription_id is distinct from p_provider_subscription_id then
    raise exception 'tracking entitlement identity conflict';
  end if;
  return v_existing.created_at = v_existing.updated_at;
end;
$$;

-- Quantity-history checks remain lightweight, but a paid subject that uses
-- multi-profile Tracking must reserve the same monitored-follower capacity as
-- identity-level Tracking. Rechecking an existing target updates rather than
-- duplicates its reservation.
create function public.reserve_tracking_target_capacity(
  p_subject_id uuid,
  p_instagram_user_id text,
  p_username text,
  p_display_name text,
  p_avatar_url text,
  p_profile_follower_count integer
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_subject_id uuid; v_target public.unfollower_targets%rowtype;
  v_relation public.tracking_subject_targets%rowtype; v_capacity integer; v_used integer;
begin
  if p_subject_id is null or coalesce(btrim(p_instagram_user_id),'')='' or coalesce(btrim(p_username),'')=''
    or p_profile_follower_count<0 then raise exception 'invalid tracking target'; end if;
  v_subject_id:=public.resolve_export_job_subject(p_subject_id);
  perform public.ensure_billing_subject(v_subject_id);
  perform 1 from public.billing_subjects where id=v_subject_id for update;
  perform pg_advisory_xact_lock(hashtextextended('tracking-subject:'||v_subject_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('unfollower-target:'||btrim(p_instagram_user_id),0));
  select e.capacity_limit into v_capacity from public.tracking_entitlements e
    where e.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
      and e.status in ('active','canceling')
      and (e.current_period_start is null or e.current_period_start<=now())
      and (e.current_period_end is null or e.current_period_end>now())
    order by e.capacity_limit desc,e.current_period_end desc nulls first,e.created_at desc limit 1;
  if v_capacity is null then raise exception 'paid tracking entitlement required'; end if;
  insert into public.unfollower_targets(instagram_user_id,username,username_normalized,display_name,avatar_url,is_private,latest_profile_follower_count)
  values(btrim(p_instagram_user_id),btrim(p_username),lower(btrim(p_username)),nullif(btrim(p_display_name),''),nullif(btrim(p_avatar_url),''),false,p_profile_follower_count)
  on conflict(instagram_user_id) do update set username=excluded.username,username_normalized=excluded.username_normalized,
    display_name=coalesce(excluded.display_name,unfollower_targets.display_name),avatar_url=coalesce(excluded.avatar_url,unfollower_targets.avatar_url),
    is_private=false,latest_profile_follower_count=excluded.latest_profile_follower_count,updated_at=now()
  returning * into v_target;
  select t.* into v_relation from public.tracking_subject_targets t
    where t.target_id=v_target.id and t.status='active'
      and t.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
    order by (t.billing_subject_id=v_subject_id) desc,t.started_at limit 1 for update;
  select coalesce(sum(t.capacity_reserved),0)::integer into v_used from public.tracking_subject_targets t
    where t.status='active' and t.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
      and (v_relation.id is null or t.id<>v_relation.id);
  if v_relation.id is null then
    if v_used+p_profile_follower_count>v_capacity then raise exception 'tracking capacity exceeded'; end if;
    insert into public.tracking_subject_targets(billing_subject_id,target_id,capacity_reserved)
      values(v_subject_id,v_target.id,p_profile_follower_count)
      on conflict(billing_subject_id,target_id) do update set status='active',stopped_at=null,
        capacity_reserved=excluded.capacity_reserved,capacity_overage=false,updated_at=now()
      returning * into v_relation;
  else
    update public.tracking_subject_targets set billing_subject_id=v_subject_id,capacity_reserved=p_profile_follower_count,
      capacity_overage=(v_used+p_profile_follower_count>v_capacity),updated_at=now()
      where id=v_relation.id returning * into v_relation;
  end if;
  return jsonb_build_object('target_id',v_target.id,'capacity_reserved',v_relation.capacity_reserved,
    'capacity_overage',v_relation.capacity_overage);
end;
$$;

create function public.start_tracking_snapshot(
  p_subject_id uuid,
  p_snapshot_id uuid,
  p_instagram_user_id text,
  p_username text,
  p_display_name text,
  p_avatar_url text,
  p_profile_follower_count integer,
  p_supported_snapshot_rows integer,
  p_max_total_pages integer,
  p_active_ttl_seconds integer default 3600,
  p_refresh_hours integer default 24
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_target public.unfollower_targets%rowtype;
  v_relation public.tracking_subject_targets%rowtype;
  v_snapshot public.unfollower_snapshots%rowtype;
  v_capacity integer;
  v_used integer;
  v_expiry timestamptz;
begin
  if p_subject_id is null or p_snapshot_id is null then raise exception 'tracking snapshot identity is required'; end if;
  if coalesce(btrim(p_instagram_user_id),'')='' or coalesce(btrim(p_username),'')='' then raise exception 'Instagram identity is required'; end if;
  if p_profile_follower_count < 0 or p_supported_snapshot_rows <= 0 or p_max_total_pages <= 0 then raise exception 'invalid tracking snapshot limits'; end if;
  if p_profile_follower_count > p_supported_snapshot_rows then raise exception 'unfollower snapshot exceeds supported capacity'; end if;
  if p_active_ttl_seconds not between 300 and 86400 or p_refresh_hours not between 1 and 168 then raise exception 'invalid tracking snapshot lifetime'; end if;

  perform public.expire_unfollower_snapshots(null,10);
  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  perform public.ensure_billing_subject(v_subject_id);
  perform 1 from public.billing_subjects where id=v_subject_id for update;
  perform pg_advisory_xact_lock(hashtextextended('tracking-subject:'||v_subject_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('unfollower-target:'||btrim(p_instagram_user_id),0));

  select e.capacity_limit into v_capacity from public.tracking_entitlements e
    where e.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
      and e.status in ('active','canceling')
      and (e.current_period_start is null or e.current_period_start<=now())
      and (e.current_period_end is null or e.current_period_end>now())
    order by e.capacity_limit desc,e.current_period_end desc nulls first,e.created_at desc limit 1;
  if v_capacity is null then raise exception 'paid tracking entitlement required'; end if;

  insert into public.unfollower_targets(instagram_user_id,username,username_normalized,display_name,avatar_url,is_private,latest_profile_follower_count)
  values(btrim(p_instagram_user_id),btrim(p_username),lower(btrim(p_username)),nullif(btrim(p_display_name),''),nullif(btrim(p_avatar_url),''),false,p_profile_follower_count)
  on conflict(instagram_user_id) do update set username=excluded.username,username_normalized=excluded.username_normalized,
    display_name=coalesce(excluded.display_name,unfollower_targets.display_name),avatar_url=coalesce(excluded.avatar_url,unfollower_targets.avatar_url),
    is_private=false,latest_profile_follower_count=excluded.latest_profile_follower_count,updated_at=now()
  returning * into v_target;

  select t.* into v_relation from public.tracking_subject_targets t
    where t.target_id=v_target.id and t.status='active'
      and t.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
    order by (t.billing_subject_id=v_subject_id) desc,t.started_at limit 1 for update;
  select coalesce(sum(t.capacity_reserved),0)::integer into v_used from public.tracking_subject_targets t
    where t.status='active' and t.billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id))
      and (v_relation.id is null or t.id<>v_relation.id);
  if v_relation.id is null then
    if v_used + p_profile_follower_count > v_capacity then raise exception 'tracking capacity exceeded'; end if;
    insert into public.tracking_subject_targets(billing_subject_id,target_id,capacity_reserved)
      values(v_subject_id,v_target.id,p_profile_follower_count)
      on conflict(billing_subject_id,target_id) do update set status='active',stopped_at=null,
        capacity_reserved=excluded.capacity_reserved,capacity_overage=false,updated_at=now()
      returning * into v_relation;
  else
    update public.tracking_subject_targets set billing_subject_id=v_subject_id,capacity_reserved=p_profile_follower_count,
      capacity_overage=(v_used+p_profile_follower_count>v_capacity),updated_at=now()
      where id=v_relation.id returning * into v_relation;
  end if;

  perform public.expire_unfollower_snapshots(v_target.id,10);
  select * into v_snapshot from public.unfollower_snapshots where target_id=v_target.id
    and status in ('complete','incomplete') and completed_at>now()-make_interval(hours=>p_refresh_hours)
    order by completed_at desc limit 1;
  if found then
    if v_snapshot.status='incomplete' then return public.unfollower_snapshot_internal_result(v_snapshot,'unavailable'); end if;
    insert into public.unfollower_snapshot_access(snapshot_id,billing_subject_id,tracking_subject_target_id,status,authorized_at)
      values(v_snapshot.id,v_subject_id,v_relation.id,'authorized',now()) on conflict do nothing;
    return public.unfollower_snapshot_internal_result(v_snapshot,'reused');
  end if;

  select * into v_snapshot from public.unfollower_snapshots where target_id=v_target.id and status in ('ready','running')
    order by created_at desc limit 1;
  if found then
    insert into public.unfollower_snapshot_access(snapshot_id,billing_subject_id,tracking_subject_target_id,status)
      values(v_snapshot.id,v_subject_id,v_relation.id,'pending') on conflict do nothing;
    return public.unfollower_snapshot_internal_result(v_snapshot,'shared_active');
  end if;

  v_expiry:=now()+make_interval(secs=>p_active_ttl_seconds);
  insert into public.unfollower_snapshots(id,target_id,tracking_subject_target_id,profile_follower_count,reserved_rows,max_total_pages,active_expires_at)
    values(p_snapshot_id,v_target.id,v_relation.id,p_profile_follower_count,greatest(p_profile_follower_count,1),p_max_total_pages,v_expiry)
    returning * into v_snapshot;
  insert into public.unfollower_snapshot_access(snapshot_id,billing_subject_id,tracking_subject_target_id,status)
    values(v_snapshot.id,v_subject_id,v_relation.id,'pending');
  return public.unfollower_snapshot_internal_result(v_snapshot,'created');
end;
$$;

create function public.tracking_unfollower_snapshot_access_status(p_snapshot_id uuid,p_subject_id uuid)
returns text language sql stable security definer set search_path=public as $$
  select a.status from public.unfollower_snapshot_access a
  where a.snapshot_id=p_snapshot_id
    and (
      (a.billing_subject_id in (select subject_id from public.tracking_related_subjects(p_subject_id))
       and exists(select 1 from public.tracking_subject_targets t where t.id=a.tracking_subject_target_id and t.status='active')
       and exists(select 1 from public.tracking_entitlements e
         where e.billing_subject_id in (select subject_id from public.tracking_related_subjects(p_subject_id))
           and e.status in ('active','canceling') and (e.current_period_start is null or e.current_period_start<=now())
           and (e.current_period_end is null or e.current_period_end>now())))
      or (a.usage_id is not null and exists(select 1 from public.entitlement_usage u
        where u.id=a.usage_id and u.billing_subject_id=public.resolve_export_job_subject(p_subject_id)))
    )
  order by a.authorized_at desc nulls last,a.created_at desc limit 1;
$$;

-- Same checkpoint invariants as 015, without touching the Export ledger.
create function public.append_tracking_snapshot_page(
  p_snapshot_id uuid,p_lease_token uuid,p_expected_page integer,p_expected_cursor text,
  p_next_cursor text,p_has_more boolean,p_page_size integer,p_credits_used integer,p_rows jsonb,
  p_active_ttl_seconds integer default 3600
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_snapshot public.unfollower_snapshots%rowtype; v_row jsonb; v_provider_items integer;
  v_processed integer:=0; v_inserted integer:=0; v_duplicates integer:=0; v_skipped integer:=0;
  v_affected integer; v_identity text; v_username text;
begin
  if p_snapshot_id is null or p_lease_token is null or p_expected_page<=0 or p_page_size<=0 or p_credits_used<0
    or p_has_more is null or p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'invalid unfollower snapshot checkpoint'; end if;
  if p_has_more and coalesce(p_next_cursor,'')='' then raise exception 'next cursor is required'; end if;
  select * into v_snapshot from public.unfollower_snapshots where id=p_snapshot_id for update;
  if not found or v_snapshot.tracking_subject_target_id is null or v_snapshot.status not in ('ready','running') then raise exception 'tracking snapshot is not active'; end if;
  if v_snapshot.lease_token is distinct from p_lease_token or v_snapshot.lease_expires_at<=now() then raise exception 'unfollower snapshot lease is not current'; end if;
  if p_expected_page=v_snapshot.pages_fetched and v_snapshot.last_input_cursor is not distinct from p_expected_cursor then
    return public.unfollower_snapshot_internal_result(v_snapshot,null,false); end if;
  if p_expected_page<>v_snapshot.pages_fetched+1 or v_snapshot.next_cursor is distinct from p_expected_cursor then raise exception 'unfollower snapshot checkpoint conflict'; end if;
  if v_snapshot.pages_fetched>=v_snapshot.max_total_pages then raise exception 'unfollower snapshot page limit reached'; end if;
  v_provider_items:=jsonb_array_length(p_rows);
  for v_row in select value from jsonb_array_elements(p_rows) loop
    exit when v_snapshot.unique_rows+v_inserted>=v_snapshot.reserved_rows;
    v_processed:=v_processed+1; v_identity:=btrim(v_row->>'instagram_user_id'); v_username:=btrim(v_row->>'username');
    if coalesce(v_identity,'')='' or coalesce(v_username,'')='' then raise exception 'stable Instagram follower identity is required'; end if;
    insert into public.unfollower_snapshot_members(snapshot_id,ordinal,instagram_user_id,username,username_normalized,full_name,verified,profile_url,avatar_url)
    values(v_snapshot.id,v_snapshot.unique_rows+v_inserted,v_identity,v_username,lower(v_username),nullif(v_row->>'full_name',''),
      case when jsonb_typeof(v_row->'verified')='boolean' then (v_row->>'verified')::boolean else null end,
      nullif(v_row->>'profile_url',''),nullif(v_row->>'avatar_url','')) on conflict do nothing;
    get diagnostics v_affected=row_count; v_inserted:=v_inserted+v_affected;
    if v_affected=0 then v_duplicates:=v_duplicates+1; end if;
  end loop;
  v_skipped:=v_provider_items-v_processed;
  update public.unfollower_snapshots set provider_rows_received=provider_rows_received+v_provider_items,
    unique_rows=unique_rows+v_inserted,duplicate_rows_dropped=duplicate_rows_dropped+v_duplicates,
    quota_rows_skipped=quota_rows_skipped+v_skipped,pages_fetched=pages_fetched+1,credits_used=credits_used+p_credits_used,
    last_input_cursor=p_expected_cursor,next_cursor=p_next_cursor,has_more=p_has_more,
    active_expires_at=now()+make_interval(secs=>p_active_ttl_seconds),updated_at=now()
    where id=v_snapshot.id returning * into v_snapshot;
  return public.unfollower_snapshot_internal_result(v_snapshot,null,true);
end;
$$;

create function public.finalize_tracking_snapshot(p_snapshot_id uuid,p_status text,p_stop_reason text,p_error_code text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_snapshot public.unfollower_snapshots%rowtype; v_status text:=p_status; v_reason text:=p_stop_reason;
begin
  if p_status not in ('complete','incomplete','failed') then raise exception 'invalid unfollower snapshot finalization'; end if;
  select * into v_snapshot from public.unfollower_snapshots where id=p_snapshot_id for update;
  if not found then raise exception 'unfollower snapshot not found'; end if;
  if v_snapshot.status not in ('ready','running') then return public.unfollower_snapshot_internal_result(v_snapshot); end if;
  if v_snapshot.tracking_subject_target_id is null then raise exception 'tracking snapshot authority is missing'; end if;
  if v_status='complete' and (v_snapshot.quota_rows_skipped>0 or v_snapshot.has_more or v_snapshot.unique_rows<v_snapshot.profile_follower_count) then
    v_status:='incomplete';
    v_reason:=case when v_snapshot.quota_rows_skipped>0 then 'quota_rows_skipped' when v_snapshot.has_more then 'pagination_incomplete' else 'coverage_shortfall' end;
  end if;
  if v_status='complete' then
    update public.unfollower_snapshot_access set status='authorized',authorized_at=coalesce(authorized_at,now()) where snapshot_id=v_snapshot.id;
  else
    delete from public.unfollower_snapshot_members where snapshot_id=v_snapshot.id;
    delete from public.unfollower_snapshot_access where snapshot_id=v_snapshot.id;
  end if;
  update public.unfollower_snapshots set status=v_status,stop_reason=v_reason,error_code=p_error_code,
    lease_token=null,lease_expires_at=null,completed_at=now(),updated_at=now()
    where id=v_snapshot.id returning * into v_snapshot;
  return public.unfollower_snapshot_internal_result(v_snapshot);
end;
$$;

create function public.stop_tracking_target(p_subject_id uuid,p_target_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_subject_id uuid:=public.resolve_export_job_subject(p_subject_id);
begin
  update public.tracking_subject_targets set status='stopped',stopped_at=now(),capacity_overage=false,updated_at=now()
    where target_id=p_target_id and status='active'
      and billing_subject_id in (select subject_id from public.tracking_related_subjects(v_subject_id));
  return found;
end;
$$;

revoke all on function public.tracking_related_subjects(uuid) from public,anon,authenticated;
revoke all on function public.merge_tracking_identity_on_verification() from public,anon,authenticated;
revoke all on function public.tracking_entitlement_status(uuid) from public,anon,authenticated;
revoke all on function public.grant_tracking_entitlement(uuid,text,text,integer,text,text,text,text,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function public.reserve_tracking_target_capacity(uuid,text,text,text,text,integer) from public,anon,authenticated;
revoke all on function public.start_tracking_snapshot(uuid,uuid,text,text,text,text,integer,integer,integer,integer,integer) from public,anon,authenticated;
revoke all on function public.tracking_unfollower_snapshot_access_status(uuid,uuid) from public,anon,authenticated;
revoke all on function public.append_tracking_snapshot_page(uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) from public,anon,authenticated;
revoke all on function public.finalize_tracking_snapshot(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.stop_tracking_target(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tracking_related_subjects(uuid) to service_role;
grant execute on function public.tracking_entitlement_status(uuid) to service_role;
grant execute on function public.grant_tracking_entitlement(uuid,text,text,integer,text,text,text,text,timestamptz,timestamptz) to service_role;
grant execute on function public.reserve_tracking_target_capacity(uuid,text,text,text,text,integer) to service_role;
grant execute on function public.start_tracking_snapshot(uuid,uuid,text,text,text,text,integer,integer,integer,integer,integer) to service_role;
grant execute on function public.tracking_unfollower_snapshot_access_status(uuid,uuid) to service_role;
grant execute on function public.append_tracking_snapshot_page(uuid,uuid,integer,text,text,boolean,integer,integer,jsonb,integer) to service_role;
grant execute on function public.finalize_tracking_snapshot(uuid,text,text,text) to service_role;
grant execute on function public.stop_tracking_target(uuid,uuid) to service_role;

commit;
