-- Future automatic Free grants receive 100 rows. Existing Free grants
-- (including legacy Free 500 and Free 100) are never modified, and the
-- legacy heal-to-500 logic from 011 is removed.
begin;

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
    values (p_subject_id, 'free', 100) on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.ensure_billing_subject(uuid) from public;
revoke execute on function public.ensure_billing_subject(uuid) from anon, authenticated;
grant execute on function public.ensure_billing_subject(uuid) to service_role;

commit;
