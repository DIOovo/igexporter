begin;

alter table public.site_feature_flags drop constraint if exists site_feature_flags_key_check;
alter table public.site_feature_flags add constraint site_feature_flags_key_check
  check (key in ('free_export_enabled', 'free_tracking_enabled'));

insert into public.site_feature_flags(key, enabled)
  values ('free_tracking_enabled', true)
  on conflict (key) do nothing;

create or replace function public.free_tracking_is_enabled()
returns boolean language plpgsql security definer set search_path = public as $$
declare v_enabled boolean;
begin
  select enabled into v_enabled from public.site_feature_flags
    where key = 'free_tracking_enabled' for share;
  return coalesce(v_enabled, false);
exception when others then
  return false;
end;
$$;
revoke all on function public.free_tracking_is_enabled() from public, anon, authenticated;
grant execute on function public.free_tracking_is_enabled() to service_role;

commit;
