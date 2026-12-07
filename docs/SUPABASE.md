# Cloud accounts (Supabase)

## What is wired

When a build has a Supabase project URL and publishable key, Anniefy switches from
device-only accounts to real ones:

| Local action (`src/store/app.ts`) | Supabase call |
| --- | --- |
| `register` | `auth.signUp`, then `auth.signInWithPassword` so the account is usable at once |
| `login` | `auth.signInWithPassword`; a device account with the same email and password is moved into the cloud account instead of being refused |
| Forgot password | `auth.resetPasswordForEmail` (link signs in to set a new one) |
| Resend confirmation | `auth.resend({ type: 'signup' })` |
| `logout` | `auth.signOut` |
| `initAuth` (on launch) | `auth.getSession` → the session survives closing the app |
| `updateProfile` | `auth.updateUser` (name and avatar live in the account's own metadata) |
| `changePassword` | re-authenticate, then `auth.updateUser({ password })` |
| `deleteAccount` | `rpc('delete_own_account')` |
| every change | debounced upsert into `user_state` — likes, history, playlists, follows, recent searches, the admin catalogue and artist submissions |
| another device saves | Realtime `postgres_changes` on the listener's row, mirrored locally so two open devices stay in step |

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

   The app reads the project's own setting (`GET /auth/v1/settings`) and shows a
   notice on the sign-up form while `mailer_autoconfirm` is still `false`, so the
   state is visible instead of guessed at.
3. Open **SQL Editor**, paste the whole of
   [`supabase/migrations/0001_anniefy.sql`](../supabase/migrations/0001_anniefy.sql)
   into the editor and press **Run**. Copying it from your code editor rather
   than retyping matters: the `$$` bodies must keep their semicolons.
   It creates `user_state`, its Row Level Security policy and
   `delete_own_account()`, creates the row the moment an account is created, adds
   the table to the `supabase_realtime` publication for live sync, and drops the
   leftover tables from earlier drafts of this schema. It is idempotent, so
   running it twice is harmless.

   Two steps need ownership of `auth.users`, which the SQL Editor does not always
   have: dropping the old `on_auth_user_created` trigger, and creating the
   `anniefy_user_state` one. Both are wrapped, so on such a project the editor
   prints a notice and finishes instead of aborting — the app writes its row on
   the first save, so nothing is lost.

   If the editor still stops with an error, run the three statements that
   actually matter and skip everything else:

   ```sql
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
   alter table public.user_state enable row level security;
   create policy "own state" on public.user_state for all to authenticated
     using (auth.uid() = user_id) with check (auth.uid() = user_id);
   ```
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

## Starting over

Paste [`supabase/wipe.sql`](../supabase/wipe.sql) into the SQL Editor and press Run to empty the project: it deletes every `user_state` row and every account (identities, sessions and refresh tokens cascade with them), and drops leftovers from earlier drafts. The table, its policy, `delete_own_account()` and the real-time publication stay, so signing up again works straight away. Running it twice is harmless.

If the editor's role may not delete accounts, the script says so and finishes; remove them in **Authentication → Users** (select all, then Delete) instead.

## "That email and password do not match"

That message means Supabase Auth has no account for that email and password. In
practice it is one of three things, all handled by the app now:

| Cause | What happens |
| --- | --- |
| The account was created on this device before cloud keys were set | The device account is verified locally, then created in Supabase with the same password, and its library is carried over |
| The account exists but was never confirmed (`Confirm email` still on) | The store signs in on the device and says sync starts after confirmation; the form offers “Resend confirmation” |
| The password really is different or forgotten | “Forgot password?” emails a reset link that signs in to set a new one |

Settings → **Cloud sync** shows the last save: a failed write is named there
(for example “the `user_state` table is missing”) instead of failing silently.

## Security notes

- Both values are public by design and end up in the JavaScript bundle. Row Level
  Security, not the key, keeps rows apart: `user_state` is scoped to `auth.uid()`.
- Never ship the `service_role` key in a `VITE_` variable.
- `delete_own_account()` is `security definer` and only deletes the caller's own row.
- `user_state` holds the listener's own track objects, so it never depends on a
  shared catalogue having a matching row.

## Realtime

The `user_state` table is added to Supabase's `supabase_realtime` publication, so
a change saved from another phone or tab arrives without a reload. The channel is
filtered to the listener's own row (`user_id=eq.<uuid>`) and Realtime still
applies Row Level Security. Without the publication the app keeps working and
simply syncs on the next sign-in.

## What is not synced

- The Spotify access token, which is `sessionStorage` only.
- Player volume, shuffle and repeat, which stay in `anniefy.player.v1` on the
  device because they describe that speaker, not the account.
