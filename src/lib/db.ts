import type { Account, Db, LibraryData } from '../types';

export const GUEST_ID = 'guest';
const KEY = 'anniefy.db.v1';
/** The signed-in account id on its own tiny key, so a full store cannot sign anyone out. */
const SESSION_KEY = 'anniefy.session.v1';
const VERSION = 1;

export type SaveStatus = 'ok' | 'trimmed' | 'failed';

export function emptyLibrary(): LibraryData {
  return { liked: [], history: [], playlists: [], following: [] };
}

export function emptyDb(): Db {
  return {
    version: VERSION,
    accounts: [],
    session: null,
    libraries: { [GUEST_ID]: emptyLibrary() },
    catalog: [],
    submissions: [],
    recentSearches: [],
  };
}

function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Defensive hydration: an older or partially written payload must never break the app. */
export function normalizeDb(input: Partial<Db> | null | undefined): Db {
  const base = emptyDb();
  if (!input || typeof input !== 'object') return base;

  const libraries: Record<string, LibraryData> = { ...base.libraries };
  if (input.libraries && typeof input.libraries === 'object') {
    for (const [key, value] of Object.entries(input.libraries)) {
      if (!value || typeof value !== 'object') continue;
      libraries[key] = {
        liked: isArray(value.liked) ? value.liked : [],
        history: isArray(value.history) ? value.history : [],
        playlists: isArray(value.playlists) ? value.playlists : [],
        following: isArray(value.following) ? value.following : [],
      };
    }
  }

  return {
    version: VERSION,
    accounts: isArray(input.accounts) ? input.accounts : [],
    session: typeof input.session === 'string' ? input.session : null,
    libraries,
    catalog: isArray(input.catalog) ? input.catalog : [],
    submissions: isArray(input.submissions) ? input.submissions : [],
    recentSearches: isArray(input.recentSearches) ? input.recentSearches.filter((s) => typeof s === 'string') : [],
  };
}

export function loadDb(): Db {
  if (typeof localStorage === 'undefined') return emptyDb();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return withMirroredSession(emptyDb());
    return withMirroredSession(normalizeDb(JSON.parse(raw) as Partial<Db>));
  } catch {
    return withMirroredSession(emptyDb());
  }
}

/**
 * The account id is mirrored outside the main payload: if that payload is full,
 * corrupt or cleared, a refresh still lands the listener back in their account.
 */
function withMirroredSession(db: Db): Db {
  if (db.session) return db;
  try {
    const id = localStorage.getItem(SESSION_KEY);
    if (!id || !db.accounts.some((account) => account.id === id)) return db;
    return { ...db, session: id, libraries: { ...db.libraries, [id]: db.libraries[id] ?? emptyLibrary() } };
  } catch {
    return db;
  }
}

function mirrorSession(session: string | null): void {
  try {
    if (session) localStorage.setItem(SESSION_KEY, session);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // The mirror is a safety net, never a hard requirement.
  }
}

function trimHistories(libraries: Record<string, LibraryData>): Record<string, LibraryData> {
  const out: Record<string, LibraryData> = {};
  for (const [key, lib] of Object.entries(libraries)) {
    out[key] = { ...lib, history: lib.history.slice(0, 60) };
  }
  return out;
}

/**
 * Writes the whole app state. A full store must never cost the account, the
 * playlists or the likes, so a failed write is retried with only the listening
 * history shortened, and the account id is always mirrored on its own key.
 */
export function saveDb(db: Db): SaveStatus {
  if (typeof localStorage === 'undefined') return 'failed';
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    mirrorSession(db.session);
    return 'ok';
  } catch {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...db, libraries: trimHistories(db.libraries) }));
      mirrorSession(db.session);
      return 'trimmed';
    } catch {
      mirrorSession(db.session);
      return 'failed';
    }
  }
}

export function activeUser(db: Db): Account | null {
  if (!db.session) return null;
  return db.accounts.find((account) => account.id === db.session) ?? null;
}

export function activeLibrary(db: Db): LibraryData {
  const key = db.session && db.libraries[db.session] ? db.session : GUEST_ID;
  return db.libraries[key] ?? emptyLibrary();
}

export function libraryOf(db: Db, userId: string | null): LibraryData {
  const key = userId ?? GUEST_ID;
  return db.libraries[key] ?? emptyLibrary();
}
