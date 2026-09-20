-- Persist the latest public profile presentation fields already returned by
-- an explicit Follower Tracker check. Existing tracked accounts remain valid
-- with null metadata until the next user-initiated check.
begin;

alter table public.tracked_accounts
  add column if not exists display_name text,
  add column if not exists avatar_url text;

commit;
