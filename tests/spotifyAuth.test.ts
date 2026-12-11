import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Spotify's token endpoint is the only place a browser app can get a new access
 * token, so these tests pin the behaviour the docs require: a 401 means renew
 * once and retry once, never a dead end, and a temporary failure must not throw
 * the sign-in away.
 */

class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const storage = new MemoryStorage();
(globalThis as unknown as { sessionStorage: Storage }).sessionStorage = storage as unknown as Storage;

vi.stubEnv('VITE_SPOTIFY_CLIENT_ID', 'client-id');

const { spotifyFetch, storeSpotifyToken, getSpotifyToken, SpotifyAuthError } = await import(
  '../src/lib/spotify'
);

const REFRESH_KEY = 'anniefy.spotify.refresh';

function json(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function bearer(url: string, init?: RequestInit): string {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  return url.includes('accounts.spotify.com') ? 'token-endpoint' : String(headers.Authorization ?? '');
}

beforeEach(() => {
  storage.clear();
  storeSpotifyToken('stale-token', 3600);
  storage.setItem(REFRESH_KEY, 'refresh-1');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.stubEnv('VITE_SPOTIFY_CLIENT_ID', 'client-id');
});

describe('spotifyFetch token lifecycle', () => {
  it('renews the token once and retries the request', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const who = bearer(url, init);
      calls.push(who);
      if (who === 'token-endpoint') {
        return json({ access_token: 'fresh-token', expires_in: 3600, refresh_token: 'refresh-2' });
      }
      if (who === 'Bearer stale-token') return json({ error: { status: 401 } }, 401);
      if (who === 'Bearer fresh-token') return json({ id: 'playlist-1' });
      return json({ error: { status: 403 } }, 403);
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await spotifyFetch<{ id: string }>('/playlists/playlist-1', 'stale-token');

    expect(data.id).toBe('playlist-1');
    // Exactly one renewal, exactly one retry.
    expect(calls.filter((who) => who === 'token-endpoint')).toHaveLength(1);
    expect(calls.filter((who) => who === 'Bearer stale-token')).toHaveLength(1);
    expect(calls.filter((who) => who === 'Bearer fresh-token')).toHaveLength(1);
    // The new token and Spotify's rotated refresh token are both kept.
    expect(getSpotifyToken()?.accessToken).toBe('fresh-token');
    expect(storage.getItem(REFRESH_KEY)).toBe('refresh-2');
  });

  it('stops retrying when the renewed token is rejected too', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const who = bearer(String(input), init);
      calls.push(who);
      if (who === 'token-endpoint') return json({ access_token: 'fresh-token', expires_in: 3600 });
      return json({ error: { status: 401 } }, 401);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(spotifyFetch('/playlists/x', 'stale-token')).rejects.toThrow(/Connect again/);
    // One retry, never a third request with the rejected or renewed token.
    expect(calls.filter((who) => who === 'Bearer fresh-token')).toHaveLength(1);
    expect(calls.filter((who) => who === 'token-endpoint')).toHaveLength(1);
    // A rejected sign-in is thrown away so the app stops retrying it.
    expect(getSpotifyToken()).toBeNull();
    expect(storage.getItem(REFRESH_KEY)).toBeNull();
  });

  it('keeps the sign-in when the token endpoint is temporarily unavailable', async () => {
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const who = bearer(String(input), init);
      if (who === 'token-endpoint') return json({ error: 'server_error' }, 503);
      return json({ error: { status: 401 } }, 401);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(spotifyFetch('/playlists/x', 'stale-token')).rejects.toThrow(/could not be reached/);
    expect(getSpotifyToken()?.accessToken).toBe('stale-token');
    expect(storage.getItem(REFRESH_KEY)).toBe('refresh-1');
  });

  it('asks the listener to connect when there is nothing to renew with', async () => {
    storage.removeItem(REFRESH_KEY);
    const fetchMock = vi.fn(async () => json({ error: { status: 401 } }, 401));
    vi.stubGlobal('fetch', fetchMock);

    await expect(spotifyFetch('/playlists/x', 'stale-token')).rejects.toBeInstanceOf(SpotifyAuthError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a signed-in token without touching the network', async () => {
    const { spotifyAccessToken } = await import('../src/lib/spotify');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(spotifyAccessToken()).resolves.toBe('stale-token');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
