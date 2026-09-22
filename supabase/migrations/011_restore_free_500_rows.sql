-- Restore the lifetime base Free allowance to 500 rows. Preserve grant IDs,
-- existing allocations, and all usage; never add a second Free grant.
begin;

create table if not exists public.free_allowance_upgrade_audit (
  -- Deliberately no FK: a verified identity merge may discard a duplicate
  -- Free grant, while its upgrade audit must remain available.
  grant_id uuid primary key,
  billing_subject_id uuid not null references public.billing_subjects(id),
  previous_rows_total integer not null check (previous_rows_total > 0 and previous_rows_total < 500),
  new_rows_total integer not null default 500 check (new_rows_total = 500),
  upgraded_at timestamptz not null default now()
);

alter table public.free_allowance_upgrade_audit enable row level security;
revoke all on table public.free_allowance_upgrade_audit from public, anon, authenticated;
grant select on table public.free_allowance_upgrade_audit to service_role;

insert into public.free_allowance_upgrade_audit
  (grant_id, billing_subject_id, previous_rows_total)
select id, billing_subject_id, rows_total
from public.entitlement_grants
where plan = 'free' and rows_total < 500
on conflict (grant_id) do nothing;

update public.entitlement_grants
set rows_total = 500
where plan = 'free' and rows_total < 500;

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
    -- Also heal a pre-policy insertion that raced the migration cutover.
    insert into public.free_allowance_upgrade_audit
      (grant_id, billing_subject_id, previous_rows_total)
    select id, billing_subject_id, rows_total
      from public.entitlement_grants
      where billing_subject_id = p_subject_id and plan = 'free' and rows_total < 500
    on conflict (grant_id) do nothing;
    update public.entitlement_grants
      set rows_total = 500
      where billing_subject_id = p_subject_id and plan = 'free' and rows_total < 500;
  end if;
end;
$$;

revoke all on function public.ensure_billing_subject(uuid) from public;
revoke execute on function public.ensure_billing_subject(uuid) from anon, authenticated;
grant execute on function public.ensure_billing_subject(uuid) to service_role;

commit;
