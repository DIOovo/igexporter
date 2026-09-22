-- Grant-scoped accounting. Apply only after reviewing the backfill audit below.
-- Historical grant dates and row totals are never changed.
begin;

create table public.entitlement_usage_allocations (
  id uuid primary key default gen_random_uuid(),
  usage_id uuid not null references public.entitlement_usage(id),
  grant_id uuid not null references public.entitlement_grants(id),
  allocation_order integer not null check (allocation_order > 0),
  rows_reserved integer not null check (rows_reserved > 0),
  rows_consumed integer not null default 0 check (rows_consumed >= 0 and rows_consumed <= rows_reserved),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (usage_id, grant_id),
  unique (usage_id, allocation_order)
);
create index entitlement_usage_allocations_grant_idx on public.entitlement_usage_allocations(grant_id);
create index entitlement_usage_allocations_usage_idx on public.entitlement_usage_allocations(usage_id, allocation_order);
alter table public.entitlement_usage_allocations enable row level security;
revoke all on table public.entitlement_usage_allocations from public, anon, authenticated;
grant select, insert, update on table public.entitlement_usage_allocations to service_role;

-- The old pool cannot identify the original grant when several were eligible.
-- Make every such deterministic reconstruction visible for production review.
create table public.entitlement_allocation_backfill_audit (
  usage_id uuid primary key references public.entitlement_usage(id),
  eligible_grants integer not null,
  allocation_basis text not null,
  created_at timestamptz not null default now()
);
alter table public.entitlement_allocation_backfill_audit enable row level security;
revoke all on table public.entitlement_allocation_backfill_audit from public, anon, authenticated;
grant select on table public.entitlement_allocation_backfill_audit to service_role;

-- Backfill active reservations and committed usage in original time order. Favor
-- currently active grants to preserve the pre-migration visible balance. Where
-- several grants existed, original ownership is unknowable: record that fact.
do $$
declare
  v_usage public.entitlement_usage%rowtype;
  v_grant public.entitlement_grants%rowtype;
  v_needed integer;
  v_capacity integer;
  v_take integer;
  v_order integer;
  v_eligible integer;
begin
  for v_usage in select * from public.entitlement_usage
    where status = 'committed' or (status = 'reserved' and expires_at > now())
    order by created_at, id
  loop
    v_needed := case when v_usage.status = 'committed' then v_usage.rows_consumed else v_usage.rows_reserved end;
    if v_needed = 0 then continue; end if;
    select count(*) into v_eligible from public.entitlement_grants g
      where g.billing_subject_id = v_usage.billing_subject_id
        and g.created_at <= v_usage.created_at
        and (g.billing_period_start is null or g.billing_period_start <= v_usage.created_at);
    if v_eligible > 1 then
      insert into public.entitlement_allocation_backfill_audit(usage_id, eligible_grants, allocation_basis)
        values (v_usage.id, v_eligible, 'active-now first; then plan/expiry/created_at/id');
    end if;
    v_order := 0;
    for v_grant in select * from public.entitlement_grants g
      where g.billing_subject_id = v_usage.billing_subject_id
        and g.created_at <= v_usage.created_at
        and (g.billing_period_start is null or g.billing_period_start <= v_usage.created_at)
      order by case when g.billing_period_end is null or g.billing_period_end > now() then 0 else 1 end,
        case when g.plan = 'subscription' and g.billing_period_end is not null then 0
          when g.plan in ('starter','scale') and g.billing_period_end is not null then 1
          when g.plan = 'free' then 2 else 3 end,
        g.billing_period_end asc nulls last, g.created_at, g.id
    loop
      select greatest(0, v_grant.rows_total
        - coalesce((select sum(x.rows_reserved) from public.entitlement_usage_allocations x
            where x.grant_id = v_grant.id), 0))::integer into v_capacity;
      v_take := least(v_needed, v_capacity);
      if v_take > 0 then
        v_order := v_order + 1;
        insert into public.entitlement_usage_allocations
          (usage_id, grant_id, allocation_order, rows_reserved, rows_consumed)
        values (v_usage.id, v_grant.id, v_order, v_take,
          case when v_usage.status = 'committed' then v_take else 0 end);
        v_needed := v_needed - v_take;
      end if;
      exit when v_needed = 0;
    end loop;
    if v_needed > 0 then
      raise exception 'historical usage % cannot be allocated; review ledger before applying migration', v_usage.id;
    end if;
  end loop;
end;
$$;

-- All job finalization paths update entitlement_usage directly. This trigger
-- settles their original allocations in order, including cancel and expiry.
create function public.sync_entitlement_usage_allocations()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_left integer; v_row record; v_take integer;
begin
  if old.status <> 'reserved' or new.status = 'reserved' then return new; end if;
  v_left := case when new.status = 'committed' then new.rows_consumed else 0 end;
  for v_row in select id, rows_reserved from public.entitlement_usage_allocations
    where usage_id = new.id order by allocation_order for update
  loop
    v_take := least(v_left, v_row.rows_reserved);
    update public.entitlement_usage_allocations
      set rows_consumed = v_take, updated_at = now() where id = v_row.id;
    v_left := v_left - v_take;
  end loop;
  if v_left <> 0 then raise exception 'usage allocation settlement mismatch'; end if;
  return new;
end;
$$;
create trigger sync_entitlement_usage_allocations_after_settlement
after update of status on public.entitlement_usage
for each row execute function public.sync_entitlement_usage_allocations();

create or replace function public.reserve_export_rows(p_subject_id uuid, p_requested_rows integer, p_usage_id uuid)
returns table (reserved_rows integer, remaining_rows integer)
language plpgsql security definer set search_path = public as $$
declare
  v_grant record;
  v_available integer;
  v_take integer;
  v_reserved integer := 0;
  v_remaining integer := 0;
  v_order integer := 0;
begin
  if p_requested_rows is null or p_requested_rows <= 0 then raise exception 'invalid row reservation'; end if;
  perform public.ensure_billing_subject(p_subject_id);
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  -- Keep the existing expiration semantics. The settlement trigger releases
  -- allocations from stale reservations.
  update public.entitlement_usage set status = 'released', rows_consumed = 0, settled_at = now()
    where billing_subject_id = p_subject_id and status = 'reserved' and expires_at <= now();

  for v_grant in
    select g.id, g.rows_total, g.plan, g.billing_period_end,
      coalesce((select sum(-a.rows_delta) from public.entitlement_adjustments a
        where a.source_order_id = g.source_order_id and g.source_order_id is not null), 0) as refunded,
      coalesce((select sum(case when u.status = 'committed' then x.rows_consumed
        when u.status = 'reserved' and u.expires_at > now() then x.rows_reserved else 0 end)
        from public.entitlement_usage_allocations x
        join public.entitlement_usage u on u.id = x.usage_id
        where x.grant_id = g.id), 0) as allocated
    from public.entitlement_grants g
    where g.billing_subject_id = p_subject_id
      and (g.billing_period_start is null or g.billing_period_start <= now())
      and (g.billing_period_end is null or g.billing_period_end > now())
    order by case when g.plan = 'subscription' and g.billing_period_end is not null then 0
      when g.plan in ('starter','scale') and g.billing_period_end is not null then 1
      when g.plan = 'free' then 2 else 3 end,
      g.billing_period_end asc nulls last, g.created_at, g.id
  loop
    v_available := greatest(0, v_grant.rows_total - v_grant.refunded - v_grant.allocated)::integer;
    v_take := least(v_available, p_requested_rows - v_reserved);
    if v_take > 0 then
      if v_reserved = 0 then
        insert into public.entitlement_usage(id, billing_subject_id, rows_reserved)
          values (p_usage_id, p_subject_id, 1);
      end if;
      v_order := v_order + 1;
      insert into public.entitlement_usage_allocations(usage_id, grant_id, allocation_order, rows_reserved)
        values (p_usage_id, v_grant.id, v_order, v_take);
      v_reserved := v_reserved + v_take;
    end if;
    v_remaining := v_remaining + v_available;
  end loop;
  if v_reserved > 0 then
    update public.entitlement_usage set rows_reserved = v_reserved where id = p_usage_id;
  end if;
  return query select v_reserved, greatest(0, v_remaining - v_reserved);
end;
$$;

-- No change to settle/release public contracts; direct usage updates above
-- now reconcile allocations through the same trigger.

create function public.billing_row_balance(p_subject_id uuid)
returns table (total_rows integer, remaining_rows integer)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(g.rows_total - g.refunded), 0)::integer,
    coalesce(sum(greatest(0, g.rows_total - g.refunded - g.allocated)), 0)::integer
  from (
    select e.id, e.rows_total,
      coalesce((select sum(-a.rows_delta) from public.entitlement_adjustments a
        where a.source_order_id = e.source_order_id and e.source_order_id is not null), 0) as refunded,
      coalesce((select sum(case when u.status = 'committed' then x.rows_consumed
        when u.status = 'reserved' and u.expires_at > now() then x.rows_reserved else 0 end)
        from public.entitlement_usage_allocations x
        join public.entitlement_usage u on u.id = x.usage_id
        where x.grant_id = e.id), 0) as allocated
    from public.entitlement_grants e
    where e.billing_subject_id = p_subject_id
      and (e.billing_period_start is null or e.billing_period_start <= now())
      and (e.billing_period_end is null or e.billing_period_end > now())
  ) g;
$$;

-- The prior merge discarded the duplicate Free grant. Its allocations now
-- need to follow the retained canonical Free grant before that delete.
create or replace function public.merge_billing_subject(
  p_source_subject_id uuid, p_target_subject_id uuid
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_locked_count integer;
  v_source_customer_id uuid;
  v_target_customer_id uuid;
  v_target_canonical_subject_id uuid;
  v_source_is_canonical boolean;
  v_source_free_id uuid;
  v_target_free_id uuid;
begin
  if p_source_subject_id is null or p_target_subject_id is null then raise exception 'billing subject is required'; end if;
  if p_source_subject_id = p_target_subject_id then
    perform 1 from public.billing_subjects where id = p_source_subject_id for update;
    if not found then raise exception 'billing subject not found'; end if;
    return true;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('export-subject:' || p_source_subject_id::text, 0));
  perform 1 from public.billing_subjects where id in (p_source_subject_id, p_target_subject_id) order by id for update;
  get diagnostics v_locked_count = row_count;
  if v_locked_count <> 2 then raise exception 'billing subject not found'; end if;
  select customer_id into v_source_customer_id from public.billing_customer_subjects where billing_subject_id = p_source_subject_id;
  select customer_id into v_target_customer_id from public.billing_customer_subjects where billing_subject_id = p_target_subject_id;
  select exists (select 1 from public.billing_customers where canonical_subject_id = p_source_subject_id) into v_source_is_canonical;
  if v_source_is_canonical and v_source_customer_id is distinct from v_target_customer_id then
    raise exception 'source subject is canonical for another customer';
  end if;
  if v_source_customer_id is not null and v_target_customer_id is not null
    and v_source_customer_id <> v_target_customer_id then raise exception 'billing subjects belong to different customers'; end if;
  if v_target_customer_id is null then raise exception 'merge target has no billing customer'; end if;
  select canonical_subject_id into v_target_canonical_subject_id from public.billing_customers
    where id = v_target_customer_id for update;
  if v_target_canonical_subject_id <> p_target_subject_id then raise exception 'target subject is not canonical'; end if;
  perform 1 from public.export_jobs where billing_subject_id in (p_source_subject_id, p_target_subject_id)
    order by billing_subject_id, id for update;
  if exists (select 1 from public.export_jobs where billing_subject_id = p_source_subject_id and status in ('ready','running'))
    and exists (select 1 from public.export_jobs where billing_subject_id = p_target_subject_id and status in ('ready','running')) then
    raise exception 'both billing subjects have active export jobs';
  end if;
  if v_source_customer_id is null then
    insert into public.billing_customer_subjects(customer_id,billing_subject_id,verification_state,link_source,verified_at)
      values (v_target_customer_id,p_source_subject_id,'verified','magic_link',now());
  else
    update public.billing_customer_subjects set verification_state = 'verified', link_source = 'magic_link',
      verified_at = coalesce(verified_at, now())
      where customer_id = v_target_customer_id and billing_subject_id = p_source_subject_id;
  end if;
  select id into v_source_free_id from public.entitlement_grants where billing_subject_id = p_source_subject_id and plan = 'free';
  select id into v_target_free_id from public.entitlement_grants where billing_subject_id = p_target_subject_id and plan = 'free';
  if v_target_free_id is not null and v_source_free_id is not null then
    update public.entitlement_usage_allocations set grant_id = v_target_free_id, updated_at = now()
      where grant_id = v_source_free_id;
    delete from public.entitlement_grants where id = v_source_free_id;
  elsif v_source_free_id is not null then
    update public.entitlement_grants set billing_subject_id = p_target_subject_id where id = v_source_free_id;
  end if;
  update public.checkout_references set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.orders set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.subscriptions set billing_subject_id = p_target_subject_id where billing_subject_id = p_source_subject_id;
  update public.entitlement_grants set billing_subject_id = p_target_subject_id where billing_subject_id = p_source_subject_id;
  update public.entitlement_adjustments set billing_subject_id = p_target_subject_id where billing_subject_id = p_source_subject_id;
  update public.export_jobs set billing_subject_id = p_target_subject_id, updated_at = now() where billing_subject_id = p_source_subject_id;
  update public.entitlement_usage set billing_subject_id = p_target_subject_id where billing_subject_id = p_source_subject_id;
  return true;
end;
$$;

revoke all on function public.sync_entitlement_usage_allocations() from public, anon, authenticated;
revoke all on function public.reserve_export_rows(uuid,integer,uuid) from public, anon, authenticated;
grant execute on function public.reserve_export_rows(uuid,integer,uuid) to service_role;
revoke all on function public.billing_row_balance(uuid) from public, anon, authenticated;
grant execute on function public.billing_row_balance(uuid) to service_role;
revoke all on function public.merge_billing_subject(uuid,uuid) from public, anon, authenticated;
grant execute on function public.merge_billing_subject(uuid,uuid) to service_role;
commit;
