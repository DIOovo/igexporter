-- Atomic verified-email billing recovery.
-- Supabase Auth proves email ownership before this service-role-only RPC runs.

create or replace function public.verify_and_merge_billing_subject(
  p_subject_id uuid,
  p_email_identity_hmac text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_customer_id uuid;
  v_canonical_subject_id uuid;
  v_locked_count integer;
  v_mapping_customer_id uuid;
begin
  if p_subject_id is null then raise exception 'billing subject is required'; end if;
  if p_email_identity_hmac is null
    or p_email_identity_hmac !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid email identity hmac';
  end if;

  select id, canonical_subject_id
    into v_customer_id, v_canonical_subject_id
    from public.billing_customers
    where email_identity_hmac = p_email_identity_hmac;

  -- A verified Auth email with no billing customer grants no entitlement.
  if not found then return null; end if;

  -- Match merge_billing_subject's lock order and avoid webhook/recovery deadlocks.
  perform 1 from public.billing_subjects
    where id in (p_subject_id, v_canonical_subject_id)
    order by id
    for update;
  get diagnostics v_locked_count = row_count;
  if v_locked_count <> (case when p_subject_id = v_canonical_subject_id then 1 else 2 end) then
    raise exception 'billing subject not found';
  end if;

  select id, canonical_subject_id
    into v_customer_id, v_canonical_subject_id
    from public.billing_customers
    where email_identity_hmac = p_email_identity_hmac
    for update;
  if not found then return null; end if;

  select customer_id into v_mapping_customer_id
    from public.billing_customer_subjects
    where billing_subject_id = p_subject_id
    for update;
  if found and v_mapping_customer_id <> v_customer_id then
    raise exception 'billing subject belongs to another customer';
  end if;

  if p_subject_id <> v_canonical_subject_id then
    if not public.merge_billing_subject(p_subject_id, v_canonical_subject_id) then
      raise exception 'billing subjects could not be merged';
    end if;
  end if;

  insert into public.billing_customer_subjects
    (customer_id, billing_subject_id, verification_state, link_source, verified_at)
  values
    (v_customer_id, p_subject_id, 'verified', 'magic_link', now())
  on conflict (billing_subject_id) do update
    set verification_state = 'verified',
        link_source = 'magic_link',
        verified_at = coalesce(public.billing_customer_subjects.verified_at, now())
    where public.billing_customer_subjects.customer_id = excluded.customer_id;

  if not found then raise exception 'billing subject belongs to another customer'; end if;

  update public.billing_identity_claims
    set status = 'verified', updated_at = now()
    where customer_id = v_customer_id
      and billing_subject_id = p_subject_id
      and status = 'pending';

  return v_canonical_subject_id;
end;
$$;

revoke all on function public.verify_and_merge_billing_subject(uuid,text) from public;
revoke execute on function public.verify_and_merge_billing_subject(uuid,text) from anon, authenticated;
grant execute on function public.verify_and_merge_billing_subject(uuid,text) to service_role;
