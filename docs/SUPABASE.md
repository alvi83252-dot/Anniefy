# Cloud accounts (Supabase)

## What is wired

When a build has a Supabase project URL and publishable key, Anniefy switches from
device-only accounts to real ones:

| Local action (`src/store/app.ts`) | Supabase call |
| --- | --- |
| `register` | `auth.signUp` (name goes into user metadata) |
| `login` | `auth.signInWithPassword` |
| `logout` | `auth.signOut` |
| `initAuth` (on launch) | `auth.getSession` → the session survives closing the app |
| `updateProfile` | `profiles` upsert + `auth.updateUser` for the email |
| `changePassword` | re-authenticate, then `auth.updateUser({ password })` |
| `deleteAccount` | `rpc('delete_own_account')` |
| every library change | debounced upsert into `user_state` (likes, history, playlists, follows, recent searches) |

The session token is stored by `supabase-js` under `anniefy.auth.v1` and refreshed
automatically, so signing in once means staying signed in across launches — web,
installed PWA and the Android build.

Libraries are still mirrored to `localStorage`, so playback and the library keep working
offline. On sign-in the cloud copy and the device copy are **merged** (likes, history,
follows, and playlists by `updatedAt`), then written back.

**Without** the two keys the app stays exactly as it was: PBKDF2-SHA256 accounts in
`localStorage`, no network, no account server. Nothing is faked.

## Enabling it

1. Create a project at <https://supabase.com/dashboard> (free tier is enough).
2. Open **SQL Editor** and run
   [`supabase/migrations/0002_user_state.sql`](../supabase/migrations/0002_user_state.sql).
   It is idempotent and creates `profiles`, `user_state`, the `delete_own_account()`
   function, the new-user trigger and the Row Level Security policies. (`0001_init.sql`
   is the larger catalogue schema and is optional.)
3. **Authentication → Sign In / Providers → Email**: keep email sign-up enabled. For the
   quickest start, turn **Confirm email** off; with it on, a new account has to confirm
   from the inbox before signing in (the app says so).
4. Copy **Project URL** and the **publishable key** (`sb_publishable_…`) from
   **Project Settings → API**.
5. Put them in `.env.local` locally, and in your host's environment settings for deploys:

   ```bash
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   Vite only exposes variables prefixed `VITE_`, and they are baked in **at build time** —
   after changing them on Vercel you must redeploy.

6. The first account that signs up becomes the administrator automatically. Any other
   account can be promoted from the SQL editor:

   ```sql
   update public.profiles set role = 'admin' where id = '<user id>';
   ```

## Security notes

- Both values are public by design and end up in the JavaScript bundle. Row Level
  Security, not the key, keeps rows apart: `user_state` and `profiles` are scoped to
  `auth.uid()`, and `role` cannot be updated by clients.
- Never ship the `service_role` key in a `VITE_` variable.
- `delete_own_account()` is `security definer` and only deletes the caller's own row.
- `user_state` holds the listener's own track objects, so it never depends on the shared
  catalogue having a matching `tracks` row.

## What is not synced

- Admin catalogue entries and artist submissions (they stay on the device that reviewed
  them).
- Player preferences and the current queue — those stay local in `anniefy.player.v1`.
- The Spotify access token, which is `sessionStorage` only.
