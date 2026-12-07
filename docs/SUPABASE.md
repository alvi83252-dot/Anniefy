# Cloud accounts (Supabase)

## What is wired

When a build has a Supabase project URL and publishable key, Anniefy switches from
device-only accounts to real ones:

| Local action (`src/store/app.ts`) | Supabase call |
| --- | --- |
| `register` | `auth.signUp`, then `auth.signInWithPassword` so the account is usable at once |
| `login` | `auth.signInWithPassword` |
| `logout` | `auth.signOut` |
| `initAuth` (on launch) | `auth.getSession` → the session survives closing the app |
| `updateProfile` | `auth.updateUser` (name and avatar live in the account's own metadata) |
| `changePassword` | re-authenticate, then `auth.updateUser({ password })` |
| `deleteAccount` | `rpc('delete_own_account')` |
| every change | debounced upsert into `user_state` — likes, history, playlists, follows, recent searches, the admin catalogue and artist submissions |

**Accounts need no schema.** Supabase already ships `auth.users`, so signing up,
signing in and staying signed in work as soon as the two keys are set — there is
no `profiles` table and no sign-up trigger. The session token is stored by
`supabase-js` under `anniefy.auth.v1` and refreshed automatically, so signing in
once means staying signed in across launches — web, installed PWA and the
Android build.

There is exactly **one** table, `user_state`, holding one JSON row per account.
It exists because the library has to go somewhere that is not the session token:
Supabase puts user metadata inside the JWT, and a 500-song imported playlist
there would overflow the header limits and break sign-in for everyone with a big
library. One row per account keeps the token small and the data complete.

Libraries are still mirrored to `localStorage`, so playback and the library keep
working offline. On sign-in the cloud copy and the device copy are **merged**
(likes, history and follows by id, playlists by `updatedAt`), then written back.

**Without** the two keys the app stays exactly as it was: PBKDF2-SHA256 accounts in
`localStorage`, no network, no account server. Nothing is faked.

## Enabling it

1. Create a project at <https://supabase.com/dashboard> (free tier is enough).
2. **Authentication → Sign In / Providers → Email**: turn **Confirm email** off.
   That is the only thing standing between a new account and the app: with it off,
   signing up opens the session immediately and no inbox step exists.
3. Open **SQL Editor** and run
   [`supabase/migrations/0001_anniefy.sql`](../supabase/migrations/0001_anniefy.sql).
   It creates `user_state`, its Row Level Security policy and
   `delete_own_account()`, and drops the leftover tables from earlier drafts of
   this schema. It is idempotent, so running it twice is harmless.
4. Copy **Project URL** and the **publishable key** (`sb_publishable_…`) from
   **Project Settings → API Keys**.
5. Put them in `.env.local` locally, and in your host's environment settings for deploys:

   ```bash
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   Vite only exposes variables prefixed `VITE_`, and they are baked in **at build time** —
   after changing them on Vercel you must redeploy.

6. Administrators are named by email, not by a database column:

   ```bash
   VITE_ADMIN_EMAILS=you@example.com,partner@example.com
   ```

   Every account still works as a listener; the listed addresses also see the admin
   pages. Without any database role there is nothing a signed-in listener can
   promote themselves to.

## Security notes

- Both values are public by design and end up in the JavaScript bundle. Row Level
  Security, not the key, keeps rows apart: `user_state` is scoped to `auth.uid()`.
- Never ship the `service_role` key in a `VITE_` variable.
- `delete_own_account()` is `security definer` and only deletes the caller's own row.
- `user_state` holds the listener's own track objects, so it never depends on a
  shared catalogue having a matching row.

## What is not synced

- The Spotify access token, which is `sessionStorage` only.
- Player volume, shuffle and repeat, which stay in `anniefy.player.v1` on the
  device because they describe that speaker, not the account.
