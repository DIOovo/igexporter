-- Add a distinct $149 Scale product without changing legacy `scale` (Advanced).
begin;

alter table public.checkout_references drop constraint checkout_references_product_key_check;
alter table public.checkout_references add constraint checkout_references_product_key_check
  check (product_key in ('starter', 'scale', 'scale_pack', 'subscription', 'test'));

alter table public.orders drop constraint orders_product_key_check;
alter table public.orders add constraint orders_product_key_check
  check (product_key in ('starter', 'scale', 'scale_pack', 'subscription'));

alter table public.entitlement_grants drop constraint entitlement_grants_plan_check;
alter table public.entitlement_grants add constraint entitlement_grants_plan_check
  check (plan in ('free', 'starter', 'scale', 'scale_pack', 'subscription'));
alter table public.entitlement_grants add constraint entitlement_grants_scale_pack_period_check
  check (plan <> 'scale_pack' or (billing_period_start is not null and billing_period_end is not null));

create or replace function public.grant_entitlement_rows(
  p_subject_id uuid, p_plan text, p_rows integer, p_grant_key text,
  p_order_id uuid, p_period_start timestamptz, p_period_end timestamptz
) returns boolean language plpgsql security definer set search_path = public as $$
declare v_existing public.entitlement_grants%rowtype;
begin
  if p_rows <= 0 or p_plan not in ('starter', 'scale', 'scale_pack', 'subscription') then
    raise exception 'invalid entitlement grant';
  end if;
  if p_plan = 'scale_pack' and (p_period_start is null or p_period_end is null) then
    raise exception 'Scale grant requires a verified 12-month period';
  end if;
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;
  insert into public.entitlement_grants
    (billing_subject_id, plan, rows_total, provider, provider_grant_key, source_order_id, billing_period_start, billing_period_end)
  values (p_subject_id, p_plan, p_rows, 'waffo', p_grant_key, p_order_id, p_period_start, p_period_end)
  on conflict do nothing returning * into v_existing;
  if found then return true; end if;
  select * into v_existing from public.entitlement_grants
    where provider = 'waffo' and provider_grant_key = p_grant_key;
  if not found or v_existing.billing_subject_id <> p_subject_id or v_existing.plan <> p_plan
    or v_existing.rows_total <> p_rows or v_existing.source_order_id is distinct from p_order_id then
    raise exception 'entitlement grant identity conflict';
  end if;
  return false;
end;
$$;

-- Same allocation algorithm and order as 010; Scale joins the expiring
-- one-time tier, while old `scale` retains its Advanced meaning.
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
      when g.plan in ('starter','scale','scale_pack') and g.billing_period_end is not null then 1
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

revoke all on function public.grant_entitlement_rows(uuid,text,integer,text,uuid,timestamptz,timestamptz) from public, anon, authenticated;
revoke all on function public.reserve_export_rows(uuid,integer,uuid) from public, anon, authenticated;
grant execute on function public.grant_entitlement_rows(uuid,text,integer,text,uuid,timestamptz,timestamptz) to service_role;
grant execute on function public.reserve_export_rows(uuid,integer,uuid) to service_role;

commit;
