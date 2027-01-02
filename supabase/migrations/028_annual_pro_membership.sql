begin;
set local lock_timeout = '5s';

alter table public.checkout_references
  drop constraint checkout_references_product_key_check,
  add constraint checkout_references_product_key_check check (product_key in (
    'starter','scale','scale_pack','subscription','pro_49','pro_bundle','pro_bundle_annual','test',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly')),
  add column annual_switch_from text;
alter table public.orders
  drop constraint orders_product_key_check,
  add constraint orders_product_key_check check (product_key in (
    'starter','scale','scale_pack','subscription','pro_49','pro_bundle','pro_bundle_annual',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));
alter table public.subscriptions
  drop constraint subscriptions_product_key_check,
  add constraint subscriptions_product_key_check check (product_key in (
    'subscription','pro_49','pro_bundle','pro_bundle_annual',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));

create function public.create_annual_membership_checkout(p_subject_id uuid, p_mode text, p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_source text;
  v_count integer;
begin
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  select count(*), min(provider_subscription_id) filter (where product_key = 'pro_bundle'
    and status = 'active' and current_period_end > now() + interval '1 hour')
  into v_count, v_source
  from public.subscriptions
  where billing_subject_id = p_subject_id and provider = 'waffo'
    and (status in ('active','past_due') or (status = 'canceling' and current_period_end > now()));

  if v_count > 1 or (v_count = 1 and v_source is null) then
    raise exception 'membership subscription already exists';
  end if;

  if exists (select 1 from public.checkout_references
    where billing_subject_id = p_subject_id and mode = p_mode and status = 'pending'
      and product_key not in ('starter','scale','scale_pack','test') and expires_at > now()) then
    raise exception 'membership checkout already pending';
  end if;

  insert into public.checkout_references(id,billing_subject_id,product_key,mode,annual_switch_from)
  values (p_id,p_subject_id,'pro_bundle_annual',p_mode,v_source);
  return v_source;
end;
$$;

create function public.sync_annual_membership(
  p_subject_id uuid, p_order_id text, p_status text, p_period_start timestamptz, p_period_end timestamptz,
  p_event_at timestamptz, p_grant_export boolean, p_rows integer, p_capacity integer, p_switch boolean
) returns boolean language plpgsql security definer set search_path = public set timezone = 'UTC' as $$
declare
  v_order_id uuid;
  v_origin text;
  v_subscription public.subscriptions%rowtype;
  v_previous public.subscriptions%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_window_start timestamptz;
  v_window_end timestamptz;
  v_granted boolean := false;
begin
  if p_event_at is null or p_status is null or p_status not in ('active','canceling','canceled','past_due')
    or p_grant_export is null or p_switch is null or coalesce(p_rows,0) <= 0 or coalesce(p_capacity,0) <= 0
    or (p_period_start is null) <> (p_period_end is null)
    or (p_grant_export and (p_status <> 'active' or p_period_start is null
      or p_period_end < p_period_start + interval '12 months' - interval '2 days'
      or p_period_end > p_period_start + interval '12 months' + interval '2 days'))
    or (p_switch and not p_grant_export) then
    raise exception 'invalid annual membership state';
  end if;

  perform 1 from public.billing_subjects where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  select o.id,c.annual_switch_from into v_order_id,v_origin
  from public.orders o join public.checkout_references c on c.id = o.checkout_reference_id
  where o.provider = 'waffo' and o.provider_order_id = p_order_id
    and o.billing_subject_id = p_subject_id and c.billing_subject_id = p_subject_id
    and o.product_key = 'pro_bundle_annual' and c.product_key = o.product_key;
  if not found then raise exception 'membership order identity conflict'; end if;

  select * into v_subscription from public.subscriptions
    where provider = 'waffo' and provider_subscription_id = p_order_id;
  if found and (v_subscription.billing_subject_id <> p_subject_id
    or v_subscription.product_key <> 'pro_bundle_annual') then
    raise exception 'membership subscription identity conflict';
  end if;
  if v_subscription.id is null and (not p_grant_export or (v_origin is not null) <> p_switch) then
    raise exception 'annual membership activation does not match checkout';
  end if;
  if v_subscription.status = 'canceled' or p_event_at < v_subscription.bundle_state_at
    or p_period_start < v_subscription.current_period_start then
    return false;
  end if;
  if p_grant_export and p_period_start <> v_subscription.current_period_start
    and p_period_start < v_subscription.current_period_end then
    raise exception 'annual renewal overlaps the paid period';
  end if;

  if p_switch then
    select * into v_previous from public.subscriptions where provider = 'waffo'
      and provider_subscription_id = v_origin and billing_subject_id = p_subject_id
      and product_key = 'pro_bundle' for update;
    if not found or v_previous.current_period_end is null or p_period_start < v_previous.current_period_end then
      raise exception 'annual switch does not follow the paid monthly period';
    end if;
    update public.subscriptions set status = 'canceled', cancel_at_period_end = false,
      bundle_state_at = greatest(bundle_state_at,p_event_at), updated_at = now() where id = v_previous.id;
    update public.tracking_entitlements set status = 'canceled', updated_at = now()
      where billing_subject_id = p_subject_id and source = 'waffo'
        and provider_entitlement_key = 'subscription:' || v_origin;
  end if;

  v_start := coalesce(p_period_start, v_subscription.current_period_start);
  v_end := coalesce(p_period_end, v_subscription.current_period_end);
  if p_grant_export then
    -- Monthly anniversary windows are anchored to the paid year, including short months.
    for month_offset in 0..11 loop
      v_window_start := v_start + make_interval(months => month_offset);
      v_window_end := case when month_offset = 11 then v_end
        else v_start + make_interval(months => month_offset + 1) end;
      if public.grant_entitlement_rows(p_subject_id,'pro_49',p_rows,
        'annual-membership:' || p_order_id || ':' || extract(epoch from v_window_start)::text,
        v_order_id,v_window_start,v_window_end) then v_granted := true; end if;
    end loop;
  elsif p_status = 'canceled' then
    insert into public.entitlement_grant_closures(grant_id,effective_end,provider_subscription_id)
    select id,p_event_at,p_order_id from public.entitlement_grants
      where source_order_id = v_order_id and billing_period_end > p_event_at
    on conflict (grant_id) do update
      set effective_end = least(entitlement_grant_closures.effective_end,excluded.effective_end);
  end if;

  insert into public.subscriptions(provider,provider_subscription_id,billing_subject_id,product_key,
    status,cancel_at_period_end,current_period_start,current_period_end,bundle_state_at)
  values ('waffo',p_order_id,p_subject_id,'pro_bundle_annual',p_status,p_status = 'canceling',
    v_start,v_end,p_event_at)
  on conflict (provider,provider_subscription_id) do update set
    status = excluded.status, cancel_at_period_end = excluded.cancel_at_period_end,
    current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end,
    bundle_state_at = excluded.bundle_state_at, updated_at = now();

  perform public.grant_tracking_entitlement(p_subject_id,'tracking_pro',p_status,p_capacity,
    'yearly','waffo','subscription:' || p_order_id,p_order_id,v_start,v_end);
  return v_granted;
end;
$$;

revoke all on function public.create_annual_membership_checkout(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.create_annual_membership_checkout(uuid,text,uuid) to service_role;
revoke all on function public.sync_annual_membership(uuid,text,text,timestamptz,timestamptz,timestamptz,boolean,integer,integer,boolean)
  from public,anon,authenticated;
grant execute on function public.sync_annual_membership(uuid,text,text,timestamptz,timestamptz,timestamptz,boolean,integer,integer,boolean)
  to service_role;

notify pgrst, 'reload schema';
commit;
