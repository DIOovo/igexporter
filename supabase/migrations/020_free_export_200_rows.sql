begin;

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
    values (p_subject_id, 'free', 200) on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.ensure_billing_subject(uuid) from public, anon, authenticated;
grant execute on function public.ensure_billing_subject(uuid) to service_role;

commit;
