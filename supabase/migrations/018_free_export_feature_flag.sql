begin;

create table public.site_feature_flags (
  key text primary key check (key = 'free_export_enabled'),
  enabled boolean not null
);
insert into public.site_feature_flags(key, enabled) values ('free_export_enabled', true);
alter table public.site_feature_flags enable row level security;
revoke all on public.site_feature_flags from public, anon, authenticated;
grant select, update on public.site_feature_flags to service_role;

-- Missing/unreadable configuration never enables new promotional grants.
-- Existing balances, subject creation and paid fulfillment remain independent.
create function public.free_export_is_enabled()
returns boolean language plpgsql security definer set search_path = public as $$
declare v_enabled boolean;
begin
  select enabled into v_enabled from public.site_feature_flags
    where key = 'free_export_enabled' for share;
  return coalesce(v_enabled, false);
exception when others then
  return false;
end;
$$;
revoke all on function public.free_export_is_enabled() from public, anon, authenticated;
grant execute on function public.free_export_is_enabled() to service_role;

create or replace function public.ensure_billing_subject(p_subject_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.billing_subjects (id) values (p_subject_id) on conflict do nothing;
  if public.free_export_is_enabled() and not exists (
    select 1 from public.billing_customer_subjects m
    join public.billing_customers c on c.id = m.customer_id
    where m.billing_subject_id = p_subject_id
      and c.canonical_subject_id <> p_subject_id
  ) then
    insert into public.entitlement_grants (billing_subject_id, plan, rows_total)
    values (p_subject_id, 'free', 100) on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.ensure_billing_subject(uuid) from public, anon, authenticated;
grant execute on function public.ensure_billing_subject(uuid) to service_role;

commit;
