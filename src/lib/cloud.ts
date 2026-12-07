import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';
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
        // A confirmation or password-reset link lands back on the app with the
        // session in the URL; this lets supabase-js open it.
        detectSessionInUrl: true,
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

/** Why a call failed, so the store can recover instead of only showing text. */
export type CloudCode =
  | 'bad-credentials'
  | 'exists'
  | 'needs-confirmation'
  | 'rate-limit'
  | 'network'
  | 'unconfigured';

export interface CloudResult<T> {
  data?: T;
  error?: string;
  note?: string;
  code?: CloudCode;
  /** The account Supabase created even though no session opened yet. */
  pending?: CloudUser;
}

function codeOf(message: string): CloudCode | undefined {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials') || text.includes('invalid_grant')) {
    return 'bad-credentials';
  }
  if (
    text.includes('already registered') ||
    text.includes('already been registered') ||
    text.includes('user already exists')
  ) {
    return 'exists';
  }
  if (text.includes('email not confirmed') || text.includes('not confirmed')) {
    return 'needs-confirmation';
  }
  if (text.includes('rate limit') || text.includes('too many')) return 'rate-limit';
  if (text.includes('failed to fetch') || text.includes('network')) return 'network';
  return undefined;
}

function explain(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials') || text.includes('invalid_grant')) {
    return 'No account matches that email and password. Check the spelling, or use “Forgot password?” below.';
  }
  if (text.includes('already registered') || text.includes('already been registered')) {
    return 'An account with that email already exists — sign in instead.';
  }
  if (text.includes('email not confirmed') || text.includes('not confirmed')) {
    return 'Supabase still requires a confirmed email for this project. Open the confirmation link in your inbox, or turn “Confirm email” off in Supabase → Authentication → Sign In / Providers → Email — then sign in again.';
  }
  if (text.includes('password should be at least')) return 'Use a password with at least 8 characters.';
  if (text.includes('unable to validate email') || text.includes('invalid email')) {
    return 'Enter a valid email address.';
  }
  if (text.includes('same password')) return 'Choose a password you have not used here before.';
  if (text.includes('rate limit') || text.includes('too many')) {
    return 'Too many attempts — wait a moment and try again.';
  }
  if (text.includes('failed to fetch') || text.includes('network')) {
    return 'Cannot reach the account server. Check your connection.';
  }
  return message;
}

function result<T>(error: { message: string }): CloudResult<T> {
  return { error: explain(error.message), code: codeOf(error.message) };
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

export interface CloudAuthSettings {
  /** True when Supabase still mails a confirmation link before an account works. */
  confirmEmail: boolean;
}

let settingsCache: Promise<CloudAuthSettings> | null = null;

/**
 * Reads the project's own auth settings, so the form can say why a new account
 * is not usable yet instead of guessing. Public, unauthenticated endpoint.
 */
export function cloudAuthSettings(): Promise<CloudAuthSettings> {
  if (!cloudEnabled) return Promise.resolve({ confirmEmail: false });
  if (!settingsCache) {
    settingsCache = fetch(`${URL}/auth/v1/settings`, { headers: { apikey: KEY } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { mailer_autoconfirm?: boolean } | null) => ({
        confirmEmail: body?.mailer_autoconfirm === false,
      }))
      .catch(() => ({ confirmEmail: false }));
  }
  return settingsCache;
}

function redirectTo(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const base = (import.meta.env.BASE_URL ?? '/').replace(/\/+$/, '/');
  return `${window.location.origin}${base}`;
}

/**
 * Creates the account and opens a session in the same step. If the project still
 * has email confirmation switched on, Supabase answers with a user but no
 * session, and Supabase mails a confirmation link; that link signs the listener
 * in, so `pending` carries the account either way.
 */
export async function cloudSignUp(
  email: string,
  password: string,
  name: string,
): Promise<CloudResult<CloudUser>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { data: { name }, emailRedirectTo: redirectTo() },
  });
  if (error) return result(error);

  const created = data.user ? profileFor(data.user) : undefined;
  // Supabase hides "that email is taken" by returning a user with no identities.
  const alreadyThere = data.user ? (data.user.identities?.length ?? 0) === 0 : false;

  if (data.session?.user) return { data: profileFor(data.session.user) };

  // No session: either the email is taken, or confirmation is still required.
  const again = await sb.auth.signInWithPassword({ email, password });
  if (again.data?.user) return { data: profileFor(again.data.user) };

  const retry = again.error?.message ?? '';
  if (alreadyThere && codeOf(retry) === 'bad-credentials') {
    return {
      error: 'That email already has an account with a different password. Sign in instead, or use “Forgot password?” to reset it.',
      code: 'exists',
      pending: created,
    };
  }
  if (codeOf(retry) === 'bad-credentials') {
    return {
      error: 'The account could not be opened. Sign in with the password you just chose, or reset it below.',
      code: 'needs-confirmation',
      pending: created,
    };
  }
  return {
    error: `Account created — Supabase emailed a confirmation link to ${email}. Open it to start using the account, or turn “Confirm email” off in Supabase → Authentication → Sign In / Providers → Email to skip this step.`,
    code: 'needs-confirmation',
    note: email,
    pending: created,
  };
}

export async function cloudSignIn(email: string, password: string): Promise<CloudResult<CloudUser>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return result(error);
  if (!data.user) return { error: 'Could not open a session. Try again.' };
  return { data: profileFor(data.user) };
}

/** Sends the "confirm your address" mail again (Supabase caps how often). */
export async function cloudResendConfirmation(email: string): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { error } = await sb.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: redirectTo() },
  });
  if (error) return result(error);
  return { data: null, note: `Confirmation link sent to ${email}.` };
}

/** Emails a reset link; opening it signs the listener in to set a new password. */
export async function cloudResetPassword(email: string): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
  if (error) return result(error);
  return { data: null, note: `Reset link sent to ${email} — open it to set a new password.` };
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
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  if (!user) return { error: 'Sign in to edit your profile.' };

  const metadata: Record<string, unknown> = {};
  if (patch.name !== undefined) metadata.name = patch.name.trim();
  if (patch.avatar !== undefined) metadata.avatar = patch.avatar;
  if (Object.keys(metadata).length > 0) {
    const { error } = await sb.auth.updateUser({ data: metadata });
    if (error) return result(error);
  }

  let note: string | undefined;
  if (patch.email !== undefined && patch.email.trim().toLowerCase() !== (user.email ?? '').toLowerCase()) {
    const { error: emailError } = await sb.auth.updateUser({ email: patch.email.trim() });
    if (emailError) return result(emailError);
    note = 'Confirm the new email address from your inbox to finish the change.';
  }

  return { data: null, note };
}

export async function cloudChangePassword(current: string, next: string): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { data } = await sb.auth.getSession();
  const email = data.session?.user.email;
  if (!email) return { error: 'Sign in first.' };
  // Re-authenticate so a walk-up visitor cannot change the password.
  const { error: bad } = await sb.auth.signInWithPassword({ email, password: current });
  if (bad) return { error: 'Your current password is incorrect.' };
  const { error } = await sb.auth.updateUser({ password: next });
  if (error) return result(error);
  return { data: null };
}

export async function cloudDeleteAccount(): Promise<CloudResult<null>> {
  const sb = cloud();
  if (!sb) return { error: 'Cloud sync is not configured.', code: 'unconfigured' };
  const { error } = await sb.rpc('delete_own_account');
  if (error) return result(error);
  await cloudSignOut();
  return { data: null };
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Turns a `user_state` row into the app's library shape. */
function libraryFromRow(row: Record<string, unknown>): CloudLibrary {
  return {
    liked: list<Track>(row.liked),
    history: list<HistoryEntry>(row.history),
    playlists: list<Playlist>(row.playlists),
    following: list<Artist>(row.following),
    recentSearches: list<string>(row.recent_searches).filter((entry) => typeof entry === 'string'),
    catalog: list<Track>(row.catalog),
    submissions: list<Submission>(row.submissions),
  };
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
  return libraryFromRow(data as Record<string, unknown>);
}

// ---------------------------------------------------------------- live sync --

export type SyncState = 'off' | 'idle' | 'saving' | 'saved' | 'error';

export interface SyncStatus {
  state: SyncState;
  detail: string;
  at: number;
}

let status: SyncStatus = { state: cloudEnabled ? 'idle' : 'off', detail: '', at: 0 };
const watchers = new Set<(next: SyncStatus) => void>();

export function cloudStatus(): SyncStatus {
  return status;
}

/** Subscribes to save progress, so Settings can show what the backend is doing. */
export function subscribeSync(listener: (next: SyncStatus) => void): () => void {
  watchers.add(listener);
  listener(status);
  return () => {
    watchers.delete(listener);
  };
}

function report(state: SyncState, detail = ''): void {
  status = { state, detail, at: Date.now() };
  for (const listener of watchers) listener(status);
}

/**
 * Saves are batched: liking five songs in a row is one write, and the tab
 * closing still flushes whatever is waiting.
 */
const PUSH_GAP_MS = 900;
let timer: number | undefined;
let pending: { userId: string; payload: CloudLibrary } | null = null;

/** True while a write is queued but not yet stored. */
export function cloudPending(): boolean {
  return pending !== null;
}

export function cloudQueuePush(userId: string, payload: CloudLibrary): void {
  if (!cloudEnabled) return;
  pending = { userId, payload };
  report('saving');
  if (typeof window === 'undefined') return;
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    void cloudFlush();
  }, PUSH_GAP_MS);
}

/** The one message worth showing when the schema has not been applied yet. */
const MISSING_TABLE =
  'The user_state table is missing. Run supabase/migrations/0001_anniefy.sql in the Supabase SQL Editor.';

function explainSave(error: { message: string; code?: string }): string {
  const text = (error.message ?? '').toLowerCase();
  if (error.code === 'PGRST205' || text.includes('could not find the table')) return MISSING_TABLE;
  if (error.code === '42501' || text.includes('row-level security')) {
    return 'The database refused the save (row-level security). Sign out and in again.';
  }
  if (text.includes('failed to fetch') || text.includes('network')) {
    return 'Offline — changes are saved on this device and will sync when the connection returns.';
  }
  return error.message;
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
  const updatedAt = new Date().toISOString();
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
      updated_at: updatedAt,
    },
    { onConflict: 'user_id' },
  );
  // A failed save never blocks playback; the change is already on the device.
  if (error) {
    const detail = explainSave(error);
    console.warn('[anniefy] cloud save failed:', error.message);
    report('error', detail);
    return;
  }
  report('saved');
}

// --------------------------------------------------------------- realtime --

let channel: RealtimeChannel | null = null;

/**
 * Listens for writes from another device and hands the newer row to the app, so
 * two phones stay in step instead of only catching up on the next sign-in.
 * Realtime needs the table in the `supabase_realtime` publication, which the
 * migration adds; without it the channel simply stays quiet.
 */
export function cloudWatch(
  userId: string,
  onRemote: (remote: CloudLibrary) => void,
): () => void {
  const sb = cloud();
  if (!sb) return () => {};
  stopWatch();
  const mine = sb
    .channel(`user_state:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'user_state', filter: `user_id=eq.${userId}` },
      (message) => {
        const row = message.new as Record<string, unknown> | null;
        if (!row || !row.user_id) return;
        // Our own write echoes back; the app already has it.
        if (cloudPending()) return;
        onRemote(libraryFromRow(row));
      },
    )
    .subscribe();
  channel = mine;
  return () => {
    if (channel === mine) {
      void sb.removeChannel(mine);
      channel = null;
    }
  };
}

/** Drops the live channel (sign-out, account deletion). */
export function stopWatch(): void {
  const sb = cloud();
  if (channel && sb) {
    void sb.removeChannel(channel);
  }
  channel = null;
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
