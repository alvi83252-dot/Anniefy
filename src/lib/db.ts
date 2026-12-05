import type { Account, Db, LibraryData } from '../types';

export const GUEST_ID = 'guest';
const KEY = 'anniefy.db.v1';
const VERSION = 1;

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
    if (!raw) return emptyDb();
    return normalizeDb(JSON.parse(raw) as Partial<Db>);
  } catch {
    return emptyDb();
  }
}

export function saveDb(db: Db): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    // Storage can be full or blocked (private mode). The in-memory state stays usable.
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
