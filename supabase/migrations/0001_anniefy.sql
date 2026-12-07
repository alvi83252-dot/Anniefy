-- ---------------------------------------------------------------------------
-- Anniefy cloud data — one table, and nothing else to set up.
--
-- Accounts are Supabase Auth's own job. `auth.users` already exists in every
-- project, so signing up, signing in and staying signed in need no schema at
-- all. This file only adds the place where a listener's own data is kept, so a
-- phone, a laptop and a fresh install all open the same library.
--
-- Run once in the Supabase dashboard → SQL Editor. It is idempotent: running it
-- twice, or running it after an older draft of this schema, is harmless.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- --------------------------------------------------------------- old tables --

-- Earlier drafts created a catalogue schema (tracks, playlists, profiles, …).
-- The shipped app never reads it: the catalogue is bundled and the library is
-- kept per listener. These drops remove it, and are no-ops on a fresh project.
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
drop function if exists public.is_admin();

drop table if exists public.playlist_tracks;
drop table if exists public.playlists;
drop table if exists public.liked_songs;
drop table if exists public.followed_artists;
drop table if exists public.listening_history;
drop table if exists public.user_preferences;
drop table if exists public.licensing_records;
drop table if exists public.artist_submissions;
drop table if exists public.tracks;
drop table if exists public.albums;
drop table if exists public.artists;
drop table if exists public.genres;
drop table if exists public.music_sources;
drop table if exists public.profiles;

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

alter table public.user_state enable row level security;

drop policy if exists "own state" on public.user_state;
create policy "own state" on public.user_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- The row exists from the moment the account does, so the first like has
-- somewhere to land instead of waiting for a create-on-save.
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

drop trigger if exists anniefy_user_state on auth.users;
create trigger anniefy_user_state
  after insert on auth.users
  for each row execute function public.ensure_user_state();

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
exception
  when undefined_object then null;
end;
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
