-- ---------------------------------------------------------------------------
-- Start from zero: remove everything Anniefy has stored in this Supabase
-- project, and leave the schema in place so the next sign-up begins clean.
--
-- Paste the whole file into Dashboard -> SQL Editor and press Run. It is safe
-- to run twice, and safe on a project that never had the schema. It touches
-- nothing except what this app created.
--
-- What it removes
--   1. Every row of `user_state` — likes, history, playlists, follows, recent
--      searches, the admin catalogue and artist submissions.
--   2. Every account in `auth.users`. Supabase cascades that to
--      `auth.identities`, `auth.sessions` and `auth.refresh_tokens`, and the
--      `user_state` foreign key cascades to its row, so nothing is orphaned.
--   3. Any table left over from an earlier draft of the schema.
--
-- The table itself, its Row Level Security policy, `delete_own_account()` and
-- the real-time publication stay, so signing up again works immediately.
-- ---------------------------------------------------------------------------

-- 1. App data ---------------------------------------------------------------

do $$
declare
  removed bigint := 0;
begin
  if to_regclass('public.user_state') is not null then
    execute 'delete from public.user_state' ;
    get diagnostics removed = row_count;
  end if;
  raise notice 'Removed % user_state row(s).', removed;
end
$$;

-- 2. Accounts ---------------------------------------------------------------

do $$
begin
  delete from auth.users;
  raise notice 'Deleted every account (identities, sessions and refresh tokens went with them).';
exception
  when insufficient_privilege then
    raise notice 'This role may not delete accounts. Delete them in Dashboard -> Authentication -> Users (select all, then Delete).';
  when undefined_table then
    raise notice 'auth.users is not visible to this role. Delete accounts in Dashboard -> Authentication -> Users.';
end
$$;

-- 3. Leftovers from earlier drafts of the schema ----------------------------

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

-- 4. Say what is left -------------------------------------------------------

do $$
declare
  left_rows bigint := 0;
  left_users bigint := 0;
begin
  if to_regclass('public.user_state') is not null then
    execute 'select count(*) from public.user_state' into left_rows;
  end if;
  begin
    execute 'select count(*) from auth.users' into left_users;
  exception
    when insufficient_privilege then left_users := -1;
    when undefined_table then left_users := -1;
  end;
  raise notice 'Left: % row(s) in user_state, % account(s).', left_rows, left_users;
end
$$;
