-- Follower tracker: public-account follower-count snapshots owned by the
-- existing billing subject. This migration is additive and does not change any
-- export entitlement, reservation, or billing ledger behavior.
begin;

create table if not exists public.tracked_accounts (
  id uuid primary key default gen_random_uuid(),
  billing_subject_id uuid not null references public.billing_subjects(id),
  instagram_handle text not null check (
    char_length(instagram_handle) between 1 and 30
    and instagram_handle ~ '^[A-Za-z0-9._]+$'
    and instagram_handle !~ '^\.'
    and instagram_handle !~ '\.$'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (billing_subject_id, instagram_handle)
);

create index if not exists tracked_accounts_subject_idx
  on public.tracked_accounts (billing_subject_id);

create table if not exists public.follower_snapshots (
  id uuid primary key default gen_random_uuid(),
  tracked_account_id uuid not null references public.tracked_accounts(id) on delete cascade,
  followers_count integer not null check (followers_count >= 0),
  following_count integer check (following_count is null or following_count >= 0),
  posts_count integer check (posts_count is null or posts_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists follower_snapshots_account_created_idx
  on public.follower_snapshots (tracked_account_id, created_at desc);

alter table public.tracked_accounts enable row level security;
alter table public.follower_snapshots enable row level security;

revoke all on table public.tracked_accounts from public, anon, authenticated;
revoke all on table public.follower_snapshots from public, anon, authenticated;
grant select, insert, update, delete on table public.tracked_accounts to service_role;
grant select, insert, update, delete on table public.follower_snapshots to service_role;

commit;