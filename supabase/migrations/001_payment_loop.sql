-- Durable anonymous billing, Waffo fulfillment, and row usage accounting.
-- Apply with Supabase migrations. This migration is additive and never resets data.

create table if not exists public.billing_subjects (
  id uuid primary key,
  created_at timestamptz not null default now()
);

create table if not exists public.checkout_references (
  id uuid primary key,
  billing_subject_id uuid not null references public.billing_subjects(id),
  product_key text not null check (product_key in ('starter', 'scale', 'subscription', 'test')),
  mode text not null check (mode in ('test', 'prod')),
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed', 'expired', 'refunded')),
  provider_session_id text,
  expires_at timestamptz not null default (now() + interval '60 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  mode text not null check (mode in ('test', 'prod')),
  provider_order_id text,
  normalized_payload jsonb not null default '{}'::jsonb,
  status text not null default 'processing' check (status in ('processing', 'processed', 'failed')),
  claim_token uuid not null default gen_random_uuid(),
  attempt_count integer not null default 1 check (attempt_count > 0),
  error_code text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_order_id text not null,
  checkout_reference_id uuid not null references public.checkout_references(id),
  billing_subject_id uuid not null references public.billing_subjects(id),
  product_key text not null check (product_key in ('starter', 'scale', 'subscription')),
  billing_type text not null check (billing_type in ('one_time', 'monthly')),
  status text not null,
  currency text not null,
  amount text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_order_id)
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_subscription_id text not null,
  billing_subject_id uuid not null references public.billing_subjects(id),
  product_key text not null check (product_key = 'subscription'),
  status text not null check (status in ('active', 'canceling', 'canceled', 'past_due')),
  cancel_at_period_end boolean not null default false,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);

create table if not exists public.entitlement_grants (
  id uuid primary key default gen_random_uuid(),
  billing_subject_id uuid not null references public.billing_subjects(id),
  plan text not null check (plan in ('free', 'starter', 'scale', 'subscription')),
  rows_total integer not null check (rows_total > 0),
  provider text,
  provider_grant_key text,
  source_order_id uuid references public.orders(id),
  billing_period_start timestamptz,
  billing_period_end timestamptz,
  created_at timestamptz not null default now(),
  check (billing_period_end is null or billing_period_start is null or billing_period_end > billing_period_start),
  check ((provider is null and provider_grant_key is null) or (provider is not null and provider_grant_key is not null))
);

create unique index if not exists entitlement_grants_provider_key_unique
  on public.entitlement_grants (provider, provider_grant_key)
  where provider is not null and provider_grant_key is not null;
create unique index if not exists entitlement_grants_free_subject_unique
  on public.entitlement_grants (billing_subject_id, plan) where plan = 'free';

create table if not exists public.entitlement_adjustments (
  id uuid primary key default gen_random_uuid(),
  billing_subject_id uuid not null references public.billing_subjects(id),
  rows_delta integer not null check (rows_delta < 0),
  reason text not null,
  provider text not null,
  provider_adjustment_key text not null,
  source_order_id uuid references public.orders(id),
  created_at timestamptz not null default now(),
  unique (provider, provider_adjustment_key)
);

create table if not exists public.entitlement_usage (
  id uuid primary key,
  billing_subject_id uuid not null references public.billing_subjects(id),
  rows_reserved integer not null check (rows_reserved > 0),
  rows_consumed integer check (rows_consumed is null or (rows_consumed >= 0 and rows_consumed <= rows_reserved)),
  status text not null default 'reserved' check (status in ('reserved', 'committed', 'released')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  settled_at timestamptz,
  check ((status = 'reserved' and rows_consumed is null and settled_at is null)
    or (status in ('committed', 'released') and rows_consumed is not null and settled_at is not null))
);

create index if not exists entitlement_grants_subject_idx on public.entitlement_grants (billing_subject_id);
create index if not exists entitlement_usage_subject_idx on public.entitlement_usage (billing_subject_id, status);
create index if not exists checkout_references_subject_idx on public.checkout_references (billing_subject_id, status);
create unique index if not exists orders_checkout_reference_unique on public.orders (checkout_reference_id);
create index if not exists subscriptions_subject_idx on public.subscriptions (billing_subject_id, updated_at desc);

alter table public.billing_subjects enable row level security;
alter table public.checkout_references enable row level security;
alter table public.payment_events enable row level security;
alter table public.orders enable row level security;
alter table public.subscriptions enable row level security;
alter table public.entitlement_grants enable row level security;
alter table public.entitlement_adjustments enable row level security;
alter table public.entitlement_usage enable row level security;

revoke all on table public.billing_subjects from anon, authenticated;
revoke all on table public.checkout_references from anon, authenticated;
revoke all on table public.payment_events from anon, authenticated;
revoke all on table public.orders from anon, authenticated;
revoke all on table public.subscriptions from anon, authenticated;
revoke all on table public.entitlement_grants from anon, authenticated;
revoke all on table public.entitlement_adjustments from anon, authenticated;
revoke all on table public.entitlement_usage from anon, authenticated;

create or replace function public.ensure_billing_subject(p_subject_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.billing_subjects (id) values (p_subject_id) on conflict do nothing;
  insert into public.entitlement_grants (billing_subject_id, plan, rows_total)
  values (p_subject_id, 'free', 500) on conflict do nothing;
end;
$$;

create or replace function public.begin_payment_event(
  p_provider text, p_event_id text, p_event_type text, p_mode text,
  p_provider_order_id text, p_normalized_payload jsonb, p_retry_after_seconds integer default 300
) returns table (claimed boolean, duplicate boolean, event_status text, returned_claim_token uuid)
language plpgsql security definer set search_path = public as $$
declare v_event public.payment_events%rowtype;
begin
  insert into public.payment_events
    (provider, provider_event_id, event_type, mode, provider_order_id, normalized_payload)
  values
    (p_provider, p_event_id, p_event_type, p_mode, p_provider_order_id, coalesce(p_normalized_payload, '{}'::jsonb))
  on conflict (provider, provider_event_id) do nothing returning * into v_event;
  if found then
    return query select true, false, v_event.status, v_event.claim_token; return;
  end if;
  select * into v_event from public.payment_events
    where provider = p_provider and provider_event_id = p_event_id for update;
  if v_event.status = 'processed' or
     (v_event.status = 'processing' and v_event.updated_at > now() - make_interval(secs => greatest(coalesce(p_retry_after_seconds, 300), 0))) then
    return query select false, true, v_event.status, null::uuid; return;
  end if;
  update public.payment_events set status = 'processing', error_code = null,
    claim_token = gen_random_uuid(), attempt_count = attempt_count + 1, updated_at = now()
    where id = v_event.id returning * into v_event;
  return query select true, false, v_event.status, v_event.claim_token;
end;
$$;

create or replace function public.reserve_export_rows(p_subject_id uuid, p_requested_rows integer, p_usage_id uuid)
returns table (reserved_rows integer, remaining_rows integer)
language plpgsql security definer set search_path = public as $$
declare v_available integer; v_reserved integer;
begin
  if p_requested_rows <= 0 then raise exception 'invalid row reservation'; end if;
  perform public.ensure_billing_subject(p_subject_id);
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  update public.entitlement_usage set status = 'released', rows_consumed = 0, settled_at = now()
    where billing_subject_id = p_subject_id and status = 'reserved'
      and expires_at <= now();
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
  insert into public.entitlement_usage (id, billing_subject_id, rows_reserved) values (p_usage_id, p_subject_id, v_reserved);
  return query select v_reserved, v_available - v_reserved;
end;
$$;

create or replace function public.settle_export_rows(p_usage_id uuid, p_actual_rows integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_usage public.entitlement_usage%rowtype;
begin
  select * into v_usage from public.entitlement_usage where id = p_usage_id for update;
  if not found then return false; end if;
  if v_usage.status = 'committed' then return v_usage.rows_consumed = p_actual_rows; end if;
  if v_usage.status <> 'reserved' or v_usage.expires_at <= now()
    or p_actual_rows < 0 or p_actual_rows > v_usage.rows_reserved then return false; end if;
  update public.entitlement_usage set status = 'committed', rows_consumed = p_actual_rows, settled_at = now() where id = p_usage_id;
  return true;
end;
$$;

create or replace function public.release_export_rows(p_usage_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.entitlement_usage set status = 'released', rows_consumed = 0, settled_at = now()
    where id = p_usage_id and status = 'reserved';
  return found;
end;
$$;

create or replace function public.grant_entitlement_rows(
  p_subject_id uuid, p_plan text, p_rows integer, p_grant_key text,
  p_order_id uuid, p_period_start timestamptz, p_period_end timestamptz
) returns boolean language plpgsql security definer set search_path = public as $$
declare v_existing public.entitlement_grants%rowtype;
begin
  if p_rows <= 0 or p_plan not in ('starter', 'scale', 'subscription') then
    raise exception 'invalid entitlement grant';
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

create or replace function public.record_refund_adjustment(
  p_subject_id uuid, p_order_id uuid, p_provider_order_id text, p_rows integer
) returns boolean language plpgsql security definer set search_path = public as $$
declare v_existing public.entitlement_adjustments%rowtype; v_key text;
begin
  if p_rows <= 0 then raise exception 'invalid refund adjustment'; end if;
  v_key := 'refund:' || p_provider_order_id;
  perform 1 from public.billing_subjects where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;
  insert into public.entitlement_adjustments
    (billing_subject_id, rows_delta, reason, provider, provider_adjustment_key, source_order_id)
  values (p_subject_id, -p_rows, 'refund', 'waffo', v_key, p_order_id)
  on conflict do nothing returning * into v_existing;
  if found then return true; end if;
  select * into v_existing from public.entitlement_adjustments
    where provider = 'waffo' and provider_adjustment_key = v_key;
  if not found or v_existing.billing_subject_id <> p_subject_id
    or v_existing.rows_delta <> -p_rows or v_existing.source_order_id is distinct from p_order_id then
    raise exception 'refund adjustment identity conflict';
  end if;
  return false;
end;
$$;

revoke all on function public.ensure_billing_subject(uuid) from public;
revoke all on function public.begin_payment_event(text,text,text,text,text,jsonb,integer) from public;
revoke all on function public.reserve_export_rows(uuid,integer,uuid) from public;
revoke all on function public.settle_export_rows(uuid,integer) from public;
revoke all on function public.release_export_rows(uuid) from public;
revoke all on function public.grant_entitlement_rows(uuid,text,integer,text,uuid,timestamptz,timestamptz) from public;
revoke all on function public.record_refund_adjustment(uuid,uuid,text,integer) from public;
revoke execute on function public.ensure_billing_subject(uuid) from anon, authenticated;
revoke execute on function public.begin_payment_event(text,text,text,text,text,jsonb,integer) from anon, authenticated;
revoke execute on function public.reserve_export_rows(uuid,integer,uuid) from anon, authenticated;
revoke execute on function public.settle_export_rows(uuid,integer) from anon, authenticated;
revoke execute on function public.release_export_rows(uuid) from anon, authenticated;
revoke execute on function public.grant_entitlement_rows(uuid,text,integer,text,uuid,timestamptz,timestamptz) from anon, authenticated;
revoke execute on function public.record_refund_adjustment(uuid,uuid,text,integer) from anon, authenticated;
grant select, insert, update on table public.billing_subjects to service_role;
grant select, insert, update on table public.checkout_references to service_role;
grant select, insert, update on table public.payment_events to service_role;
grant select, insert, update on table public.orders to service_role;
grant select, insert, update on table public.subscriptions to service_role;
grant select, insert, update on table public.entitlement_grants to service_role;
grant select, insert, update on table public.entitlement_adjustments to service_role;
grant select, insert, update on table public.entitlement_usage to service_role;

grant execute on function public.ensure_billing_subject(uuid) to service_role;
grant execute on function public.begin_payment_event(text,text,text,text,text,jsonb,integer) to service_role;
grant execute on function public.reserve_export_rows(uuid,integer,uuid) to service_role;
grant execute on function public.settle_export_rows(uuid,integer) to service_role;
grant execute on function public.release_export_rows(uuid) to service_role;
grant execute on function public.grant_entitlement_rows(uuid,text,integer,text,uuid,timestamptz,timestamptz) to service_role;
grant execute on function public.record_refund_adjustment(uuid,uuid,text,integer) to service_role;
