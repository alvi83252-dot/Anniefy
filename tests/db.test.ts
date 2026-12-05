import { describe, expect, it } from 'vitest';
import { activeLibrary, activeUser, emptyDb, normalizeDb } from '../src/lib/db';

describe('normalizeDb', () => {
  it('returns a usable database for missing input', () => {
    const db = normalizeDb(null);
    expect(db.accounts).toEqual([]);
    expect(db.session).toBeNull();
    expect(db.libraries.guest).toEqual({ liked: [], history: [], playlists: [], following: [] });
  });

  it('repairs partially written libraries', () => {
    const db = normalizeDb({
      libraries: { guest: { liked: undefined } as never },
      recentSearches: ['lo-fi', 42 as never],
    });
    expect(db.libraries.guest.liked).toEqual([]);
    expect(db.libraries.guest.history).toEqual([]);
    expect(db.recentSearches).toEqual(['lo-fi']);
  });

  it('drops a session that no longer has an account', () => {
    const db = normalizeDb({ session: 'gone' });
    expect(activeUser(db)).toBeNull();
    expect(activeLibrary(db)).toBe(db.libraries.guest);
  });

  it('keeps a valid session and library', () => {
    const db = normalizeDb({
      accounts: [
        {
          id: 'u1',
          email: 'a@b.co',
          name: 'Annemari',
          avatar: null,
          role: 'admin',
          hash: 'h',
          salt: 's',
          createdAt: 1,
        },
      ],
      session: 'u1',
      libraries: { u1: { liked: [], history: [], playlists: [], following: [] } },
    });
    expect(activeUser(db)?.email).toBe('a@b.co');
    expect(activeLibrary(db)).toBe(db.libraries.u1);
  });

  it('exposes an empty database factory', () => {
    expect(emptyDb().version).toBe(1);
  });
});
