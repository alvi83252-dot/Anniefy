import { describe, expect, it, vi } from 'vitest';

// Matching is a separate concern (and would search YouTube); read the playlist
// only, and answer one song so the stored match can be checked.
vi.mock('../src/lib/youtubeMatch', () => ({
  matchOnYouTube: async (track: { title: string }) =>
    track.title === 'Song 0'
      ? {
          match: {
            videoId: 'vid000000001',
            title: 'Song 0',
            artist: 'Artist',
            art: null,
            durationMs: 180_000,
            variant: null,
          },
          reason: null,
        }
      : { match: null, reason: 'No YouTube upload of this song was close enough.' },
}));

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

  it('keeps every song in the set when nothing matches, marked honestly', async () => {
    mockSpotify({ total: 120 });
    const result = await run();
    expect(result.matched).toBe(1);
    expect(result.playlist.tracks).toHaveLength(120);
    expect(result.playlist.tracks.every((track) => track.playable === false)).toBe(true);
    expect(result.playlist.tracks[1].youtube).toBeNull();
    expect(result.playlist.tracks[1].matchNote).toMatch(/no YouTube upload/i);
  });

  it('stores the YouTube video id beside the Spotify song and keeps its order', async () => {
    mockSpotify({ total: 6 });
    const result = await run();
    expect(result.playlist.tracks.map((track) => track.title)).toEqual([
      'Song 0',
      'Song 1',
      'Song 2',
      'Song 3',
      'Song 4',
      'Song 5',
    ]);
    // The Spotify identity is kept; the match is stored next to it.
    expect(result.playlist.tracks[0].source).toBe('spotify');
    expect(result.playlist.tracks[0].sourceId).toBe('id-0');
    expect(result.playlist.tracks[0].youtube?.videoId).toBe('vid000000001');
    expect(result.playlist.tracks[0].externalUrl).toBe('https://open.spotify.com/track/id-0');
    expect(result.matched).toBe(1);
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
