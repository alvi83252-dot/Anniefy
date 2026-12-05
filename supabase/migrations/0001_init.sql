-- ---------------------------------------------------------------------------
-- Anniefy cloud schema (optional).
--
-- The shipped app is local-first and needs none of this. Run this migration only
-- when you want accounts, playlists and history to sync across devices.
-- See docs/SUPABASE.md for the full walkthrough.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- Admin check used by the write policies below.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------- tables ---

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique,
  display_name text not null default '',
  avatar_url text,
  role text not null default 'listener' check (role in ('listener', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.music_sources (
  id text primary key,               -- 'audius', 'internet-archive', 'jamendo', 'artist-submission'
  name text not null,
  homepage text,
  license_summary text
);

create table if not exists public.genres (
  id text primary key,               -- provider value, e.g. 'Lo-Fi'
  label text not null,
  position integer not null default 0
);

create table if not exists public.artists (
  id text primary key,               -- 'audius:<id>'
  source_id text not null references public.music_sources (id),
  name text not null,
  bio text,
  avatar_url text,
  cover_url text,
  permalink text,
  follower_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.albums (
  id text primary key,
  artist_id text references public.artists (id) on delete set null,
  title text not null,
  artwork_url text,
  release_date date,
  album_type text check (album_type in ('album', 'ep', 'single', 'compilation')),
  created_at timestamptz not null default now()
);

create table if not exists public.tracks (
  id text primary key,               -- 'audius:<id>' or 'local:<id>'
  source_id text not null references public.music_sources (id),
  source_track_id text not null,
  title text not null,
  artist_id text references public.artists (id) on delete set null,
  album_id text references public.albums (id) on delete set null,
  genre_id text references public.genres (id) on delete set null,
  mood text,
  duration_ms integer not null default 0,
  artwork_url text,
  audio_url text not null,
  permalink text,
  license text,
  attribution text,
  is_playable boolean not null default true,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  unique (source_id, source_track_id)
);

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete cascade,
  name text not null,
  description text,
  cover_url text,
  is_public boolean not null default false,
  imported_from text,                -- 'spotify:<playlist id>' for imports
  source_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists (id) on delete cascade,
  track_id text not null references public.tracks (id) on delete cascade,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  unique (playlist_id, track_id)
);

create table if not exists public.liked_songs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  track_id text not null references public.tracks (id) on delete cascade,
  liked_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

create table if not exists public.followed_artists (
  user_id uuid not null references public.profiles (id) on delete cascade,
  artist_id text not null references public.artists (id) on delete cascade,
  followed_at timestamptz not null default now(),
  primary key (user_id, artist_id)
);

create table if not exists public.listening_history (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  track_id text not null references public.tracks (id) on delete cascade,
  played_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  volume real not null default 0.8 check (volume >= 0 and volume <= 1),
  shuffle boolean not null default false,
  repeat_mode text not null default 'off' check (repeat_mode in ('off', 'all', 'one')),
  updated_at timestamptz not null default now()
);

create table if not exists public.licensing_records (
  id uuid primary key default gen_random_uuid(),
  track_id text not null references public.tracks (id) on delete cascade,
  license_name text not null,
  license_url text,
  attribution text,
  proof_url text,
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.artist_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid references public.profiles (id) on delete set null,
  title text not null,
  artist_name text not null,
  audio_url text not null,
  artwork_url text,
  contact_email text,
  license_name text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- --------------------------------------------------------------- indexes ---

create index if not exists tracks_artist_idx on public.tracks (artist_id);
create index if not exists tracks_genre_idx on public.tracks (genre_id) where published;
create index if not exists tracks_search_idx on public.tracks
  using gin (to_tsvector('simple', title || ' ' || coalesce(attribution, '')));
create index if not exists playlist_tracks_order_idx on public.playlist_tracks (playlist_id, position);
create index if not exists liked_songs_user_idx on public.liked_songs (user_id, liked_at desc);
create index if not exists history_user_idx on public.listening_history (user_id, played_at desc);
create index if not exists submissions_status_idx on public.artist_submissions (status, created_at desc);
create index if not exists playlists_owner_idx on public.playlists (owner_id, updated_at desc);

-- ------------------------------------------------------------------- RLS ---

alter table public.profiles enable row level security;
alter table public.music_sources enable row level security;
alter table public.genres enable row level security;
alter table public.artists enable row level security;
alter table public.albums enable row level security;
alter table public.tracks enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.liked_songs enable row level security;
alter table public.followed_artists enable row level security;
alter table public.listening_history enable row level security;
alter table public.user_preferences enable row level security;
alter table public.licensing_records enable row level security;
alter table public.artist_submissions enable row level security;

-- Profiles: public read, self write. Role escalation is blocked by revoking the column.
create policy "profiles are readable" on public.profiles for select using (true);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
revoke update (role) on public.profiles from authenticated, anon;

-- Reference catalogue: readable by everyone, writable by admins.
create policy "sources are readable" on public.music_sources for select using (true);
create policy "sources are admin managed" on public.music_sources for all using (public.is_admin()) with check (public.is_admin());

create policy "genres are readable" on public.genres for select using (true);
create policy "genres are admin managed" on public.genres for all using (public.is_admin()) with check (public.is_admin());

create policy "artists are readable" on public.artists for select using (true);
create policy "artists are admin managed" on public.artists for all using (public.is_admin()) with check (public.is_admin());

create policy "albums are readable" on public.albums for select using (true);
create policy "albums are admin managed" on public.albums for all using (public.is_admin()) with check (public.is_admin());

-- Tracks: published rows are public; drafts are admin only.
create policy "published tracks are readable" on public.tracks for select using (published or public.is_admin());
create policy "tracks are admin managed" on public.tracks for all using (public.is_admin()) with check (public.is_admin());

-- Playlists: public ones are readable, private ones belong to their owner.
create policy "visible playlists" on public.playlists for select using (is_public or owner_id = auth.uid());
create policy "own playlists insert" on public.playlists for insert with check (owner_id = auth.uid());
create policy "own playlists update" on public.playlists for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own playlists delete" on public.playlists for delete using (owner_id = auth.uid());

create policy "visible playlist tracks" on public.playlist_tracks for select using (
  exists (
    select 1 from public.playlists p
    where p.id = playlist_id and (p.is_public or p.owner_id = auth.uid())
  )
);
create policy "own playlist tracks write" on public.playlist_tracks for all using (
  exists (select 1 from public.playlists p where p.id = playlist_id and p.owner_id = auth.uid())
) with check (
  exists (select 1 from public.playlists p where p.id = playlist_id and p.owner_id = auth.uid())
);

-- Personal rows: strictly self-only.
create policy "own likes" on public.liked_songs for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own follows" on public.followed_artists for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own history read" on public.listening_history for select using (user_id = auth.uid());
create policy "own history insert" on public.listening_history for insert with check (user_id = auth.uid());
create policy "own history delete" on public.listening_history for delete using (user_id = auth.uid());
create policy "own preferences" on public.user_preferences for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Licensing and moderation stay admin-only.
create policy "licensing admin read" on public.licensing_records for select using (public.is_admin());
create policy "licensing admin write" on public.licensing_records for all using (public.is_admin()) with check (public.is_admin());

create policy "submissions readable by owner or admin" on public.artist_submissions for select using (
  submitted_by = auth.uid() or public.is_admin()
);
create policy "submissions insert by owner" on public.artist_submissions for insert with check (submitted_by = auth.uid());
create policy "submissions admin review" on public.artist_submissions for update using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- trigger ---

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------ seed rows ---

insert into public.music_sources (id, name, homepage, license_summary) values
  ('audius', 'Audius', 'https://audius.co', 'Artist-uploaded, independently licensed music'),
  ('artist-submission', 'Anniefy artist submissions', null, 'Licence verified by an administrator before publishing')
on conflict (id) do nothing;

insert into public.genres (id, label, position) values
  ('Pop', 'Pop', 1), ('Hip-Hop/Rap', 'Hip-hop', 2), ('R&B/Soul', 'R&B', 3), ('Rock', 'Rock', 4),
  ('Electronic', 'Electronic', 5), ('Classical', 'Classical', 6), ('Jazz', 'Jazz', 7),
  ('Alternative', 'Indie', 8), ('Afrobeats', 'Afrobeats', 9), ('Lo-Fi', 'Lo-fi', 10),
  ('Instrumental', 'Instrumental', 11)
on conflict (id) do nothing;

-- Promote your own account after signing up:
-- update public.profiles set role = 'admin' where id = (select id from public.profiles order by created_at limit 1);
