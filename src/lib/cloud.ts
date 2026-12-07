import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Artist, HistoryEntry, LibraryData, Playlist, Role, Submission, Track } from '../types';

/**
 * Cloud accounts and library sync.
 *
 * The app is local-first: with no keys in the build, everything keeps working
 * from localStorage. When `VITE_SUPABASE_URL` and a public key are present,
 * Supabase Auth owns the credential and the session token (so signing in
 * survives closing the app), and each listener's data is mirrored to one
 * `user_state` row. The key is public by design — Row Level Security, not the
 * key, is what keeps one listener's row away from another's.
 *
 * Accounts need no schema: `auth.users` is part of every Supabase project. The
 * only thing this file expects in the database is `user_state`
 * (supabase/migrations/0001_anniefy.sql), and a missing row is created on the
 * first save.
 */

const URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  ''
).trim();

/** True when this build was given a Supabase project. */
export const cloudEnabled = URL.length > 0 && KEY.length > 0;

/** Supabase keeps the session (and refreshes it) under this key on the device. */
const AUTH_STORAGE_KEY = 'anniefy.auth.v1';

/** Comma-separated emails that are administrators in cloud mode. */
const ADMIN_EMAILS = (import.meta.env.VITE_ADMIN_EMAILS ?? '')
  .split(',')
  .map((entry) => entry.trim().toLowerCase())
  .filter(Boolean);

let client: SupabaseClient | null = null;

export function cloud(): SupabaseClient | null {
  if (!cloudEnabled) return null;
  if (!client) {
    client = createClient(URL, KEY, {
      auth: {
        storageKey: AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

export interface CloudUser {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  role: Role;
}

export interface CloudLibrary extends LibraryData {
  recentSearches: string[];
  catalog: Track[];
  submissions: Submission[];
}

export interface CloudResult<T> {
  data?: T;
  error?: string;
  note?: string;
}

function explain(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials')) return 'That email and password do not match.';
  if (text.includes('already registered') || text.includes('already been registered')) {
    return 'An account with that email already exists. Try signing in.';
  }
  if (text.includes('email not confirmed')) {
    return 'This project still requires an email confirmation. Turn “Confirm email” off in Supabase → Authentication → Sign In / Providers → Email, then try again.';
  }
  if (text.includes('password should be at least')) return 'Use a password with at least 8 characters.';
  if (text.includes('unable to validate email') || text.includes('invalid email')) {
    return 'Enter a valid email address.';
  }
  if (text.includes('rate limit') || text.includes('too many')) {
    return 'Too many attempts — wait a moment and try again.';
  }
  if (text.includes('failed to fetch') || text.includes('network')) {
    return 'Cannot reach the account server. Check your connection.';
  }
  return message;
}

/**
 * The app's view of a Supabase user. The display name and avatar live in the
 * account's own metadata — no `profiles` table to create or keep in step.
 */
function profileFor(user: User): CloudUser {
  const meta = user.user_metadata ?? {};
  const email = (user.email ?? '').toLowerCase();
  const name =
    typeof meta.name === 'string' && meta.name.trim()
      ? meta.name.trim()
      : email.split('@')[0] || 'Listener';
  return {
    id: user.id,
    email,
    name,
    avatar: typeof meta.avatar === 'string' && meta.avatar ? meta.avatar : null,
    role: ADMIN_EMAILS.includes(email) ? 'admin' : 'listener',
  };
}

/**
 * Creates the account and opens a session in the same step. If the project still
 * has email confirmation switched on, Supabase answers with a user but no
 * session; signing in immediately then either works (confirmation is off, the
 * normal case) or returns the one thing to change.
 */
export async function cloudSignUp(
  email: string,
  password: string,
  name: string,
): Promise<CloudResult<CloudUser>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.' };
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { data: { name } },
  });
  if (error) return { error: explain(error.message) };

  let user = data.session ? data.user : null;
  if (!user) {
    const again = await sb.auth.signInWithPassword({ email, password });
    if (again.error) return { error: explain(again.error.message) };
    user = again.data.user;
  }
  if (!user) return { error: 'The account was created but no session opened. Try signing in.' };
  return { data: profileFor(user) };
}

export async function cloudSignIn(email: string, password: string): Promise<CloudResult<CloudUser>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.' };
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return { error: explain(error.message) };
  if (!data.user) return { error: 'Could not open a session. Try again.' };
  return { data: profileFor(data.user) };
}

/** The session saved on this device, restored on the next launch. */
export async function cloudRestore(): Promise<CloudUser | null> {
  const sb = cloud();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  return user ? profileFor(user) : null;
}

export async function cloudSignOut(): Promise<void> {
  const sb = cloud();
  if (!sb) return;
  try {
    await sb.auth.signOut();
  } catch {
    // The local session is cleared either way.
  }
}

export async function cloudUpdateProfile(patch: {
  name?: string;
  avatar?: string | null;
  email?: string;
}): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.' };
  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  if (!user) return { error: 'Sign in to edit your profile.' };

  const metadata: Record<string, unknown> = {};
  if (patch.name !== undefined) metadata.name = patch.name.trim();
  if (patch.avatar !== undefined) metadata.avatar = patch.avatar;
  if (Object.keys(metadata).length > 0) {
    const { error } = await sb.auth.updateUser({ data: metadata });
    if (error) return { error: explain(error.message) };
  }

  let note: string | undefined;
  if (patch.email !== undefined && patch.email.trim().toLowerCase() !== (user.email ?? '').toLowerCase()) {
    const { error: emailError } = await sb.auth.updateUser({ email: patch.email.trim() });
    if (emailError) return { error: explain(emailError.message) };
    note = 'Confirm the new email address from your inbox to finish the change.';
  }

  return { data: null, note };
}

export async function cloudChangePassword(current: string, next: string): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.' };
  const { data } = await sb.auth.getSession();
  const email = data.session?.user.email;
  if (!email) return { error: 'Sign in first.' };
  // Re-authenticate so a walk-up visitor cannot change the password.
  const { error: bad } = await sb.auth.signInWithPassword({ email, password: current });
  if (bad) return { error: 'Your current password is incorrect.' };
  const { error } = await sb.auth.updateUser({ password: next });
  if (error) return { error: explain(error.message) };
  return { data: null };
}

export async function cloudDeleteAccount(): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.' };
  const { error } = await sb.rpc('delete_own_account');
  if (error) return { error: explain(error.message) };
  await cloudSignOut();
  return { data: null };
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export async function cloudPull(userId: string): Promise<CloudLibrary | null> {
  const sb = cloud();
  if (!sb) return null;
  const { data, error } = await sb
    .from('user_state')
    .select('liked, history, playlists, following, recent_searches, catalog, submissions')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    liked: list<Track>(data.liked),
    history: list<HistoryEntry>(data.history),
    playlists: list<Playlist>(data.playlists),
    following: list<Artist>(data.following),
    recentSearches: list<string>(data.recent_searches).filter((entry) => typeof entry === 'string'),
    catalog: list<Track>(data.catalog),
    submissions: list<Submission>(data.submissions),
  };
}

/**
 * Saves are batched: liking five songs in a row is one write, and the tab
 * closing still flushes whatever is waiting.
 */
const PUSH_GAP_MS = 900;
let timer: number | undefined;
let pending: { userId: string; payload: CloudLibrary } | null = null;

export function cloudQueuePush(userId: string, payload: CloudLibrary): void {
  if (!cloudEnabled) return;
  pending = { userId, payload };
  if (typeof window === 'undefined') return;
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    void cloudFlush();
  }, PUSH_GAP_MS);
}

export async function cloudFlush(): Promise<void> {
  if (typeof window !== 'undefined' && timer) {
    window.clearTimeout(timer);
    timer = undefined;
  }
  const job = pending;
  pending = null;
  if (!job) return;
  const sb = cloud();
  if (!sb) return;
  const { error } = await sb.from('user_state').upsert(
    {
      user_id: job.userId,
      liked: job.payload.liked,
      history: job.payload.history,
      playlists: job.payload.playlists,
      following: job.payload.following,
      recent_searches: job.payload.recentSearches,
      catalog: job.payload.catalog,
      submissions: job.payload.submissions,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  // A failed save never blocks playback; the change is already on the device.
  if (error) console.warn('[anniefy] cloud save failed:', error.message);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void cloudFlush();
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void cloudFlush();
    });
  }
}
