-- Privacy-preserving billing customer identity and verified subject merging.
-- This migration is additive and does not bind or rewrite existing anonymous subjects.

create table if not exists public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  email_identity_hmac text not null unique
    check (email_identity_hmac ~ '^[0-9a-f]{64}$'),
  canonical_subject_id uuid not null unique references public.billing_subjects(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_customer_subjects (
  customer_id uuid not null references public.billing_customers(id),
  billing_subject_id uuid not null unique references public.billing_subjects(id),
  verification_state text not null
    check (verification_state in ('waffo_observed', 'verified')),
  link_source text not null
    check (link_source in ('waffo_first_purchase', 'magic_link', 'reconciliation')),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  primary key (customer_id, billing_subject_id),
  check (
    (verification_state = 'verified' and verified_at is not null)
    or (verification_state = 'waffo_observed' and verified_at is null)
  )
);

create table if not exists public.billing_identity_claims (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.billing_customers(id),
  billing_subject_id uuid not null references public.billing_subjects(id),
  provider text not null,
  provider_order_id text not null,
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (customer_id, billing_subject_id, provider, provider_order_id)
);

create index if not exists billing_customer_subjects_customer_idx
  on public.billing_customer_subjects (customer_id);
create index if not exists billing_identity_claims_subject_idx
  on public.billing_identity_claims (billing_subject_id, status);

alter table public.billing_customers enable row level security;
alter table public.billing_customer_subjects enable row level security;
alter table public.billing_identity_claims enable row level security;

revoke all on table public.billing_customers from anon, authenticated;
revoke all on table public.billing_customer_subjects from anon, authenticated;
revoke all on table public.billing_identity_claims from anon, authenticated;

-- Preserve anonymous Free grants while preventing a verified alias from
-- regenerating another Free grant when an old browser cookie is seen again.
create or replace function public.ensure_billing_subject(p_subject_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.billing_subjects (id) values (p_subject_id) on conflict do nothing;
  if not exists (
    select 1
    from public.billing_customer_subjects m
    join public.billing_customers c on c.id = m.customer_id
    where m.billing_subject_id = p_subject_id
      and c.canonical_subject_id <> p_subject_id
  ) then
    insert into public.entitlement_grants (billing_subject_id, plan, rows_total)
    values (p_subject_id, 'free', 500) on conflict do nothing;
  end if;
end;
$$;

create or replace function public.find_or_create_billing_customer(
  p_email_identity_hmac text,
  p_subject_id uuid
) returns table (
  binding_outcome text,
  returned_customer_id uuid,
  returned_canonical_subject_id uuid
)
language plpgsql security definer set search_path = public as $$
declare
  v_customer public.billing_customers%rowtype;
  v_subject_customer_id uuid;
begin
  if p_email_identity_hmac is null
    or p_email_identity_hmac !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid email identity hmac';
  end if;

  perform 1 from public.billing_subjects
    where id = p_subject_id for update;
  if not found then raise exception 'billing subject not found'; end if;

  select customer_id into v_subject_customer_id
    from public.billing_customer_subjects
    where billing_subject_id = p_subject_id;

  select * into v_customer
    from public.billing_customers
    where email_identity_hmac = p_email_identity_hmac
    for update;

  if found then
    if v_customer.canonical_subject_id = p_subject_id
      or v_subject_customer_id = v_customer.id then
      return query select 'existing'::text, v_customer.id, v_customer.canonical_subject_id;
    else
      return query select 'conflict'::text, v_customer.id, v_customer.canonical_subject_id;
    end if;
    return;
  end if;

  if v_subject_customer_id is not null then
    raise exception 'billing subject already belongs to another customer';
  end if;

  begin
    insert into public.billing_customers (email_identity_hmac, canonical_subject_id)
    values (p_email_identity_hmac, p_subject_id)
    returning * into v_customer;
  exception when unique_violation then
    select * into v_customer
      from public.billing_customers
      where email_identity_hmac = p_email_identity_hmac
      for update;
    if not found then raise; end if;
    return query select 'conflict'::text, v_customer.id, v_customer.canonical_subject_id;
    return;
  end;

  insert into public.billing_customer_subjects
    (customer_id, billing_subject_id, verification_state, link_source)
  values
    (v_customer.id, p_subject_id, 'waffo_observed', 'waffo_first_purchase');

  return query select 'created'::text, v_customer.id, v_customer.canonical_subject_id;
end;
$$;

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

  -- Lock in UUID order so opposite-direction merge requests cannot deadlock.
  perform 1 from public.billing_subjects
    where id in (p_source_subject_id, p_target_subject_id)
    order by id
    for update;
  get diagnostics v_locked_count = row_count;
  if v_locked_count <> 2 then raise exception 'billing subject not found'; end if;

  select customer_id into v_source_customer_id
    from public.billing_customer_subjects
    where billing_subject_id = p_source_subject_id;
  select customer_id into v_target_customer_id
    from public.billing_customer_subjects
    where billing_subject_id = p_target_subject_id;

  select exists (
    select 1 from public.billing_customers
    where canonical_subject_id = p_source_subject_id
  ) into v_source_is_canonical;

  if v_source_is_canonical and v_source_customer_id is distinct from v_target_customer_id then
    raise exception 'source subject is canonical for another customer';
  end if;
  if v_source_customer_id is not null
    and v_target_customer_id is not null
    and v_source_customer_id <> v_target_customer_id then
    raise exception 'billing subjects belong to different customers';
  end if;

  if v_target_customer_id is null then
    raise exception 'merge target has no billing customer';
  end if;

  select canonical_subject_id into v_target_canonical_subject_id
    from public.billing_customers
    where id = v_target_customer_id
    for update;
  if v_target_canonical_subject_id <> p_target_subject_id then
    raise exception 'target subject is not canonical';
  end if;

  if v_source_customer_id is null then
    insert into public.billing_customer_subjects
      (customer_id, billing_subject_id, verification_state, link_source, verified_at)
    values
      (v_target_customer_id, p_source_subject_id, 'verified', 'magic_link', now());
  else
    update public.billing_customer_subjects
      set verification_state = 'verified', link_source = 'magic_link',
        verified_at = coalesce(verified_at, now())
      where customer_id = v_target_customer_id
        and billing_subject_id = p_source_subject_id;
  end if;

  select exists (
    select 1 from public.entitlement_grants
    where billing_subject_id = p_target_subject_id and plan = 'free'
  ) into v_target_has_free;

  if v_target_has_free then
    delete from public.entitlement_grants
      where billing_subject_id = p_source_subject_id and plan = 'free';
  else
    update public.entitlement_grants
      set billing_subject_id = p_target_subject_id
      where billing_subject_id = p_source_subject_id and plan = 'free';
  end if;

  update public.checkout_references
    set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.orders
    set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.subscriptions
    set billing_subject_id = p_target_subject_id, updated_at = now()
    where billing_subject_id = p_source_subject_id;
  update public.entitlement_grants
    set billing_subject_id = p_target_subject_id
    where billing_subject_id = p_source_subject_id;
  update public.entitlement_adjustments
    set billing_subject_id = p_target_subject_id
    where billing_subject_id = p_source_subject_id;
  update public.entitlement_usage
    set billing_subject_id = p_target_subject_id
    where billing_subject_id = p_source_subject_id;

  return true;
end;
$$;

revoke all on function public.ensure_billing_subject(uuid) from public;
revoke all on function public.find_or_create_billing_customer(text,uuid) from public;
revoke all on function public.merge_billing_subject(uuid,uuid) from public;
revoke execute on function public.ensure_billing_subject(uuid) from anon, authenticated;
revoke execute on function public.find_or_create_billing_customer(text,uuid) from anon, authenticated;
revoke execute on function public.merge_billing_subject(uuid,uuid) from anon, authenticated;

grant select, insert, update, delete on table public.billing_customers to service_role;
grant select, insert, update, delete on table public.billing_customer_subjects to service_role;
grant select, insert, update, delete on table public.billing_identity_claims to service_role;
grant execute on function public.ensure_billing_subject(uuid) to service_role;
grant execute on function public.find_or_create_billing_customer(text,uuid) to service_role;
grant execute on function public.merge_billing_subject(uuid,uuid) to service_role;
