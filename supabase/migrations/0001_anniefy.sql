-- ---------------------------------------------------------------------------
-- Anniefy cloud data — one table, and nothing else to set up.
--
-- Accounts are Supabase Auth's own job. `auth.users` already exists in every
-- project, so signing up, signing in and staying signed in need no schema at
-- all. This file only adds the place where a listener's own data is kept, so a
-- phone, a laptop and a fresh install all open the same library.
--
-- Paste the whole file into the Supabase dashboard → SQL Editor and press Run.
-- It is idempotent: running it twice, or running it after an older draft of
-- this schema, is harmless. Steps that need to be the owner of `auth.users`
-- (the sign-up trigger) are wrapped so that a project where the SQL Editor
-- lacks that ownership prints a notice and carries on instead of aborting —
-- the app creates its row on the first save either way.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- --------------------------------------------------------------- old tables --

-- Earlier drafts created a catalogue schema (tracks, playlists, profiles, …).
-- The shipped app never reads it: the catalogue is bundled and the library is
-- kept per listener. These drops remove it, and are no-ops on a fresh project.
drop table if exists public.playlist_tracks cascade;
drop table if exists public.playlists cascade;
drop table if exists public.liked_songs cascade;
drop table if exists public.followed_artists cascade;
drop table if exists public.listening_history cascade;
drop table if exists public.user_preferences cascade;
drop table if exists public.licensing_records cascade;
drop table if exists public.artist_submissions cascade;
drop table if exists public.tracks cascade;
drop table if exists public.albums cascade;
drop table if exists public.artists cascade;
drop table if exists public.genres cascade;
drop table if exists public.music_sources cascade;
drop table if exists public.profiles cascade;

-- A sign-up trigger from an older draft. Dropping it requires owing
-- `auth.users`; when the editor is not the owner this is skipped, not fatal.
do $$
begin
  drop trigger if exists on_auth_user_created on auth.users;
exception
  when insufficient_privilege then
    raise notice 'Skipped dropping public trigger on_auth_user_created: this role does not own auth.users.';
end
$$;

do $$
begin
  drop function if exists public.handle_new_user();
  drop function if exists public.is_admin();
exception
  when dependent_objects_still_exist then
    raise notice 'Left the old helper functions in place: something still depends on them.';
  when insufficient_privilege then
    raise notice 'Left the old helper functions in place: no permission to drop them.';
end
$$;

-- --------------------------------------------------------------- user_state --

-- One row per account, holding the whole state as JSON. Track objects travel
-- with the row, so nothing here depends on a shared catalogue.
create table if not exists public.user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  liked jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  playlists jsonb not null default '[]'::jsonb,
  following jsonb not null default '[]'::jsonb,
  recent_searches jsonb not null default '[]'::jsonb,
  catalog jsonb not null default '[]'::jsonb,
  submissions jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Upgrading a project that already ran the older version of this file.
alter table public.user_state add column if not exists catalog jsonb not null default '[]'::jsonb;
alter table public.user_state add column if not exists submissions jsonb not null default '[]'::jsonb;
alter table public.user_state add column if not exists updated_at timestamptz not null default now();

alter table public.user_state enable row level security;

drop policy if exists "own state" on public.user_state;
create policy "own state" on public.user_state
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- The policy is what keeps rows apart; these grants keep the table reachable
-- even on a project whose default privileges were tightened.
grant select, insert, update, delete on public.user_state to authenticated;

-- The row exists from the moment the account does, so the first like has
-- somewhere to land instead of waiting for a create-on-save. Optional: the app
-- upserts its own row, so a project that refuses the trigger still works.
create or replace function public.ensure_user_state()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  insert into public.user_state (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

do $$
begin
  drop trigger if exists anniefy_user_state on auth.users;
  create trigger anniefy_user_state
    after insert on auth.users
    for each row execute function public.ensure_user_state();
  raise notice 'user_state rows will be created together with each new account.';
exception
  when insufficient_privilege then
    raise notice 'Could not attach the sign-up trigger (this role does not own auth.users). Not a problem: the app creates its row on the first save.';
  when undefined_object then
    raise notice 'Could not attach the sign-up trigger (auth.users not visible). Not a problem: the app creates its row on the first save.';
end
$$;

-- Live sync: a change on one device reaches the others without a reload.
-- Adding a table that is already published raises, so it is guarded.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'user_state'
  ) then
    alter publication supabase_realtime add table public.user_state;
  end if;
  raise notice 'user_state is in the supabase_realtime publication.';
exception
  when undefined_object then
    -- The publication does not exist yet on this project.
    begin
      create publication supabase_realtime for table public.user_state;
      raise notice 'Created the supabase_realtime publication for user_state.';
    exception
      when insufficient_privilege then
        raise notice 'Could not create the realtime publication. Live push is skipped; data still syncs on the next sign-in.';
    end;
  when insufficient_privilege then
    raise notice 'Could not add user_state to supabase_realtime. Live push is skipped; data still syncs on the next sign-in.';
end
$$;

-- -------------------------------------------------------- account deletion --

-- Lets someone delete their own account from Settings without the app ever
-- holding a service-role key.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_own_account() from public;
grant execute on function public.delete_own_account() to authenticated;

-- Run this on its own afterwards to confirm the table is reachable:
--   select user_id, updated_at from public.user_state limit 1;
