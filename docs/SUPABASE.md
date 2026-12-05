# Optional cloud backend (Supabase)

## The honest status

This build is **local-first**. Accounts, playlists, likes, follows, history and admin
actions are stored in this browser:

| Local key | Contents |
| --- | --- |
| `anniefy.db.v1` | accounts, session, libraries (per user + guest), admin catalogue, submissions, recent searches |
| `anniefy.player.v1` | last queue, position, volume, shuffle and repeat |
| `anniefy.spotify.token` | Spotify token, **sessionStorage only** |

Passwords are stored as PBKDF2-SHA256 hashes (150k iterations, per-user random salt).
Nothing is sent to a server.

The Supabase schema is provided below and in
[`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql), but the
client adapter that would call it is **not wired into this build**, because that needs a
project URL and keys. There is no fake "cloud" toggle: when the keys exist, the adapter
is the piece to add. Until then, the app keeps working exactly as it does now.

## What works today

- Sign up, sign in, sign out, profile and avatar editing, password change, delete account
- Unlimited playlists, likes, follows, history, recent searches — all persisted on reload
- Admin review and publishing on the same device
- Guest mode with automatic library merge into the first account created

## Enabling cloud sync

1. Create a project at <https://supabase.com/dashboard> (free tier is enough).
2. Open **SQL Editor** and run [`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql).
3. **Authentication → Providers → Email**: enable email sign-up. For the simplest
   start, turn off "Confirm email" while testing.
4. Copy the project URL and the **anon** public key from **Project Settings → API**.
5. Create `.env.local` (never commit it):

   ```bash
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```

6. Sign up once, then promote yourself in the SQL editor:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = (select id from public.profiles order by created_at limit 1);
   ```

7. Add the adapter. The store already funnels every mutation through one commit point,
   so the work is contained:

   | Local action (`src/store/app.ts`) | Supabase call |
   | --- | --- |
   | `register` / `login` / `logout` | `auth.signUpWithPassword`, `auth.signInWithPassword`, `auth.signOut` |
   | `toggleLike` | `upsert` / `delete` on `liked_songs` |
   | `recordPlay` | `insert` into `listening_history` |
   | create/update/delete playlist | `playlists` + `playlist_tracks` |
   | `addTracksToPlaylist` / `reorderPlaylist` | `playlist_tracks` positions |
   | `toggleFollow` | `followed_artists` |
   | `submitSelection` / `reviewSubmission` | `artist_submissions` |
   | admin catalogue | `tracks`, `licensing_records` |

   Replace the local load in `src/lib/db.ts` with a fetch of the signed-in user's rows,
   then keep the same `AppState` shape so components do not change.

## Security notes

- Only the **anon** key belongs in the browser. Never ship the `service_role` key in a
  `VITE_` variable — it is bundled into public JavaScript.
- Every user table has Row Level Security enabled. Personal rows (`liked_songs`,
  `followed_artists`, `listening_history`, `user_preferences`) are `auth.uid()`-scoped.
- Playlists are readable only when public or owned; writes require ownership.
- `tracks`, `artists`, `albums`, `genres`, `music_sources`, `licensing_records` and
  moderation are admin-only for writes.
- `role` is revoked for `authenticated`/`anon` updates, so nobody can promote
  themselves; use the SQL editor (or a service-role job) instead.
- Uploaded files should go to Storage with owner-scoped policies, and public access
  rules should mirror `tracks.published`. The current admin flow links to audio that is
  hosted elsewhere instead of re-hosting it.

## Why local-first by default

It keeps the free tier free, avoids a mandatory account, and makes the app deployable
as a static site with no secrets. Cloud sync is a deliberate upgrade, not a requirement
for listening.
