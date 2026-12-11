begin;

alter table public.entitlement_grants drop constraint entitlement_grants_plan_check;
alter table public.entitlement_grants add constraint entitlement_grants_plan_check
  check (plan in ('free','starter','scale','scale_pack','subscription','pro_49','export_trial'));
alter table public.entitlement_grants add constraint entitlement_grants_export_trial_check
  check (plan <> 'export_trial' or (
    provider is not distinct from 'second_export_trial'
    and provider_grant_key is not null and rows_total = 50
    and source_order_id is null and billing_period_end is not null
  ));

create function public.claim_second_export_trial(p_subject_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_subject_id uuid;
  v_free_grant public.entitlement_grants%rowtype;
begin
  if p_subject_id is null or not public.free_export_is_enabled() then return 'ineligible'; end if;

  -- Match the order used by create_export_job and verified identity recovery.
  perform pg_advisory_xact_lock(hashtextextended('export-subject:' || p_subject_id::text, 0));
  v_subject_id := public.resolve_export_job_subject(p_subject_id);
  perform 1 from public.billing_subjects where id = v_subject_id for update;
  if not found then return 'ineligible'; end if;

  -- Expired grants still count as a prior claim. Prior paid grants also exclude the subject.
  if exists (select 1 from public.entitlement_grants
      where billing_subject_id = v_subject_id and plan <> 'free')
    or exists (select 1 from public.export_jobs
      where billing_subject_id = v_subject_id and status in ('ready','running')) then
    return 'ineligible';
  end if;
  select * into v_free_grant from public.entitlement_grants
    where billing_subject_id = v_subject_id and plan = 'free';
  if not found then return 'ineligible'; end if;
  if coalesce((
    select sum(a.rows_consumed) from public.entitlement_usage_allocations a
    join public.entitlement_usage u on u.id = a.usage_id
    where a.grant_id = v_free_grant.id and u.status = 'committed'
  ), 0) < v_free_grant.rows_total then
    return 'ineligible';
  end if;

  if get_byte(decode(md5('second-export-trial-v1:' || v_subject_id::text), 'hex'), 0) >= 128 then
    return 'control';
  end if;

  insert into public.entitlement_grants
    (billing_subject_id, plan, rows_total, provider, provider_grant_key, billing_period_end)
  values (v_subject_id, 'export_trial', 50, 'second_export_trial', v_subject_id::text, now() + interval '7 days');
  return 'bonus';
end;
$$;

-- The existing merge preserves ledger history. Expire the incoming bonus
-- when the destination has already received one, leaving allocations intact.
create function public.expire_duplicate_second_export_trial()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.billing_period_end > now() and exists (
    select 1 from public.entitlement_grants
    where billing_subject_id = new.billing_subject_id and plan = 'export_trial'
  ) then
    new.billing_period_end := now();
  end if;
  return new;
end;
$$;
create trigger expire_duplicate_second_export_trial_on_merge
before update of billing_subject_id on public.entitlement_grants
for each row when (old.plan = 'export_trial' and old.billing_subject_id <> new.billing_subject_id)
execute function public.expire_duplicate_second_export_trial();

revoke all on function public.claim_second_export_trial(uuid) from public, anon, authenticated;
grant execute on function public.claim_second_export_trial(uuid) to service_role;
revoke all on function public.expire_duplicate_second_export_trial() from public, anon, authenticated;

commit;
