begin;

alter table public.checkout_references drop constraint checkout_references_product_key_check,
  add constraint checkout_references_product_key_check
  check (product_key in ('starter','scale','scale_pack','subscription','pro_49','pro_bundle','test',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));
alter table public.orders drop constraint orders_product_key_check,
  add constraint orders_product_key_check
  check (product_key in ('starter','scale','scale_pack','subscription','pro_49','pro_bundle',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly'));
alter table public.subscriptions drop constraint subscriptions_product_key_check,
  add constraint subscriptions_product_key_check
  check (product_key in ('subscription','pro_49','pro_bundle',
    'tracking_weekly','tracking_pro','tracking_plus','tracking_yearly')),
  add column bundle_state_at timestamptz;

create function public.create_bundle_checkout_reference(p_subject_id uuid, p_mode text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  if exists (
    select 1 from public.subscriptions
    where billing_subject_id = p_subject_id and provider = 'waffo'
    and (status in ('active','past_due') or (status = 'canceling' and current_period_end > now()))
  ) then raise exception 'membership subscription already exists'; end if;

  if exists (
    select 1 from public.checkout_references
    where billing_subject_id = p_subject_id and mode = p_mode and status = 'pending'
    and product_key not in ('starter','scale','scale_pack','test') and expires_at > now()
  ) then raise exception 'membership checkout already pending'; end if;

  insert into public.checkout_references(id, billing_subject_id, product_key, mode)
  values (p_id, p_subject_id, 'pro_bundle', p_mode);
end;
$$;

create function public.sync_bundle_subscription(
  p_subject_id uuid, p_order_id text, p_status text,
  p_period_start timestamptz, p_period_end timestamptz,
  p_event_at timestamptz, p_grant_export boolean, p_rows integer, p_capacity integer
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid;
  v_subscription public.subscriptions%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_granted boolean := false;
begin
  if p_event_at is null or p_status is null or p_status not in ('active','canceling','canceled','past_due')
    or p_grant_export is null or coalesce(p_rows, 0) <= 0 or coalesce(p_capacity, 0) <= 0
    or (p_period_start is null) <> (p_period_end is null)
    or p_period_end <= p_period_start
    or (p_grant_export and (p_status <> 'active' or p_period_start is null)) then
    raise exception 'invalid membership subscription state';
  end if;

  perform 1 from public.billing_subjects where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  select id into v_order_id from public.orders
    where provider = 'waffo' and provider_order_id = p_order_id
      and billing_subject_id = p_subject_id and product_key = 'pro_bundle';
  if not found then raise exception 'membership order identity conflict'; end if;

  select * into v_subscription from public.subscriptions
    where provider = 'waffo' and provider_subscription_id = p_order_id;
  if found and (v_subscription.billing_subject_id <> p_subject_id
    or v_subscription.product_key <> 'pro_bundle') then
    raise exception 'membership subscription identity conflict';
  end if;
  if v_subscription.id is null and not p_grant_export then
    raise exception 'membership subscription not activated';
  end if;
  if v_subscription.status = 'canceled'
    or p_event_at < v_subscription.bundle_state_at
    or p_period_start < v_subscription.current_period_start then
    return false;
  end if;

  v_period_start := coalesce(p_period_start, v_subscription.current_period_start);
  v_period_end := coalesce(p_period_end, v_subscription.current_period_end);

  if p_grant_export then
    -- A bundle uses the existing Export Pro row-allocation rules and Tracking Pro capacity rules.
    v_granted := public.grant_entitlement_rows(p_subject_id, 'pro_49', p_rows,
      'subscription:' || p_order_id || ':' || extract(epoch from v_period_start)::text,
      v_order_id, v_period_start, v_period_end);
  end if;

  insert into public.subscriptions(provider, provider_subscription_id, billing_subject_id,
    product_key, status, cancel_at_period_end, current_period_start, current_period_end, bundle_state_at)
  values ('waffo', p_order_id, p_subject_id, 'pro_bundle', p_status, p_status = 'canceling',
    v_period_start, v_period_end, p_event_at)
  on conflict (provider, provider_subscription_id) do update set
    status = excluded.status, cancel_at_period_end = excluded.cancel_at_period_end,
    current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end,
    bundle_state_at = excluded.bundle_state_at, updated_at = now();

  perform public.grant_tracking_entitlement(p_subject_id, 'tracking_pro', p_status, p_capacity,
    'monthly', 'waffo', 'subscription:' || p_order_id, p_order_id, v_period_start, v_period_end);
  return v_granted;
end;
$$;

revoke all on function public.create_bundle_checkout_reference(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.create_bundle_checkout_reference(uuid,text,uuid) to service_role;
revoke all on function public.sync_bundle_subscription(uuid,text,text,timestamptz,timestamptz,timestamptz,boolean,integer,integer) from public,anon,authenticated;
grant execute on function public.sync_bundle_subscription(uuid,text,text,timestamptz,timestamptz,timestamptz,boolean,integer,integer) to service_role;

commit;
