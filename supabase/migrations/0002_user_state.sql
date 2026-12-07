-- ---------------------------------------------------------------------------
-- Anniefy cloud accounts + library sync.
--
-- This is the migration the shipped client actually uses. It is idempotent, so
-- it works whether or not 0001_init.sql has been applied:
--
--   * `profiles`  — display name, avatar and role for each signed-in listener
--   * `user_state` — that listener's likes, history, playlists, follows and
--                    recent searches, kept as one JSON row per account
--   * `delete_own_account()` — lets someone delete their own account from the
--                    app without a service-role key
--
-- Run it in the Supabase dashboard → SQL Editor, then sign up once.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles ---

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique,
  display_name text not null default '',
  avatar_url text,
  role text not null default 'listener' check (role in ('listener', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles are readable" on public.profiles;
create policy "profiles are readable" on public.profiles for select using (true);

drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);

drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Nobody can promote themselves; admins are set from the SQL editor.
revoke update (role) on public.profiles from authenticated, anon;

-- -------------------------------------------------------------- user_state ---

create table if not exists public.user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  liked jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  playlists jsonb not null default '[]'::jsonb,
  following jsonb not null default '[]'::jsonb,
  recent_searches jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_state enable row level security;

drop policy if exists "own state" on public.user_state;
create policy "own state" on public.user_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- -------------------------------------------------------------- new users ----

-- The first account becomes the administrator, the same rule the local-first
-- build used. Everyone after that is a listener.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  first_account boolean;
begin
  select not exists (select 1 from public.profiles where role = 'admin') into first_account;

  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    case when first_account then 'admin' else 'listener' end
  )
  on conflict (id) do nothing;

  insert into public.user_state (user_id) values (new.id)
  on conflict (user_id) do nothing;

  -- 0001_init.sql ships a preferences table; keep it seeded when it exists.
  if to_regclass('public.user_preferences') is not null then
    insert into public.user_preferences (user_id) values (new.id)
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill anyone who signed up before this migration ran.
insert into public.profiles (id, display_name)
select u.id,
       coalesce(nullif(u.raw_user_meta_data ->> 'name', ''), split_part(u.email, '@', 1))
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

insert into public.user_state (user_id)
select p.id from public.profiles p
where not exists (select 1 from public.user_state s where s.user_id = p.id)
on conflict (user_id) do nothing;

-- ------------------------------------------------------- account deletion ----

create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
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
