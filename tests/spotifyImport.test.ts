import { describe, expect, it, vi } from 'vitest';

// Matching is a separate concern (and would call Audius); read the playlist only.
vi.mock('../src/lib/audius', () => ({ searchTracks: async () => [] }));

const { importPlaylist } = await import('../src/lib/spotify');

function entry(index: number) {
  return {
    id: `id-${index}`,
    name: `Song ${index}`,
    duration_ms: 180_000,
    artists: [{ name: 'Artist', id: 'artist-1' }],
    album: { name: 'Album', release_date: '2020-05-01', images: [{ url: 'https://img.test/a.jpg' }] },
    external_urls: { spotify: `https://open.spotify.com/track/id-${index}` },
  };
}

interface MockOptions {
  total: number;
  /** How many items the server actually returns per request. */
  pageSize?: number;
  /** Whether the answers carry a `next` URL at all (Spotify sometimes omits it). */
  next?: boolean;
  /** Entry field name: `track` before the 2026 rename, `item` after it. */
  field?: 'track' | 'item';
  /** Which endpoint answers: the modern `/items`, the older `/tracks`, or both. */
  endpoint?: 'items' | 'tracks' | 'both';
}

function mockSpotify(options: MockOptions) {
  const { total, pageSize = 100, next = true, field = 'track', endpoint = 'both' } = options;
  const calls: string[] = [];

  const fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    calls.push(url);

    if (url.includes('?limit=')) {
      const modern = url.includes('/items');
      if (endpoint === 'tracks' && modern) return notFound();
      if (endpoint === 'items' && !modern) return notFound();

      const offset = Number(new URL(url).searchParams.get('offset') ?? '0');
      const count = Math.max(0, Math.min(pageSize, total - offset));
      const items = Array.from({ length: count }, (_, index) => {
        const value = entry(offset + index);
        return field === 'item' ? { item: value } : { track: value };
      });
      return json({
        items,
        total,
        offset,
        next:
          next && offset + count < total
            ? `https://api.spotify.com/v1/playlists/pl${modern ? '/items' : '/tracks'}?limit=${pageSize}&offset=${offset + count}`
            : null,
      });
    }

    // Playlist metadata.
    return json({ name: 'Big list', tracks: { total }, images: [], external_urls: { spotify: 'https://open.spotify.com/playlist/pl' } });
  });

  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

function json(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

function notFound() {
  return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
}

async function run() {
  return importPlaylist({ playlistId: 'pl', token: 'token' });
}

describe('reading a whole playlist', () => {
  it('reads all 510 songs, not the first page', async () => {
    mockSpotify({ total: 510 });
    const result = await run();
    expect(result.total).toBe(510);
    expect(result.playlist.tracks).toHaveLength(510);
    expect(result.playlist.tracks[509].title).toBe('Song 509');
    expect(result.reported).toBe(510);
  });

  it('keeps reading when Spotify sends no next link', async () => {
    mockSpotify({ total: 510, next: false });
    const result = await run();
    expect(result.total).toBe(510);
    expect(result.playlist.tracks.at(-1)?.title).toBe('Song 509');
  });

  it('skips nothing when a page comes back smaller than asked for', async () => {
    mockSpotify({ total: 510, pageSize: 50 });
    const result = await run();
    expect(result.total).toBe(510);
    expect(new Set(result.playlist.tracks.map((track) => track.sourceId)).size).toBe(510);
  });

  it('handles the renamed /items endpoint and its item field', async () => {
    mockSpotify({ total: 240, field: 'item', endpoint: 'items' });
    const result = await run();
    expect(result.total).toBe(240);
  });

  it('still handles the older /tracks endpoint', async () => {
    mockSpotify({ total: 150, endpoint: 'tracks' });
    const result = await run();
    expect(result.total).toBe(150);
  });

  it('keeps every song playable-through-Spotify when nothing matches', async () => {
    mockSpotify({ total: 120 });
    const result = await run();
    expect(result.matched).toBe(0);
    expect(result.playlist.tracks.every((track) => track.playable === false)).toBe(true);
  });

  it('fails with a sentence, not an empty playlist, when Spotify returns nothing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) =>
        String(input).includes('?limit=') ? json({ items: [], total: 0 }) : json({ name: 'Empty', tracks: { total: 0 } }),
      ),
    );
    await expect(run()).rejects.toThrow(/no songs/i);
  });
});
