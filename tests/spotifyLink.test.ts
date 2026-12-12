import { beforeEach, describe, expect, it, vi } from 'vitest';

// Matching is a separate concern; answer one song so the stored match is visible.
vi.mock('../src/lib/youtubeMatch', () => ({
  matchOnYouTube: async (track: { title: string }) =>
    track.title === 'Brazil'
      ? {
          match: {
            videoId: 'vid000000001',
            title: 'Brazil',
            artist: 'Declan McKenna',
            art: null,
            durationMs: 252_000,
            variant: null,
          },
          reason: null,
        }
      : { match: null, reason: 'No YouTube upload of this song was close enough.' },
}));

const { importSpotifyLink, LinkTracksUnavailable } = await import('../src/lib/spotifyLink');

function song(index: number, title = `Song ${index}`) {
  return {
    id: String(index).padStart(22, '0'),
    title,
    artist: 'Declan McKenna',
    durationMs: 252_000,
    playable: true,
  };
}

function answer(body: unknown, status = 200, type = 'application/json') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => type },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('importing a real playlist link', () => {
  it('reads every song and keeps Spotify order', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        answer({
          name: 'Cafe',
          owner: 'Annemari.06',
          cover: 'https://i.scdn.co/image/cover.jpg',
          tracks: [song(1, 'Brazil'), song(2), song(3)],
          truncated: false,
        }),
      ),
    );

    const result = await importSpotifyLink('https://open.spotify.com/playlist/3HI23UgK9Vnp085nnHh8jt');
    expect(result.total).toBe(3);
    expect(result.playlist.tracks.map((track) => track.title)).toEqual(['Brazil', 'Song 2', 'Song 3']);
    expect(result.playlist.name).toBe('Cafe');
    expect(result.playlist.cover).toBe('https://i.scdn.co/image/cover.jpg');
    expect(result.playlist.externalUrl).toBe(
      'https://open.spotify.com/playlist/3HI23UgK9Vnp085nnHh8jt',
    );
    // The link import plays from YouTube, so no Spotify player is involved.
    expect(result.playlist.tracks[0].source).toBe('spotify');
    expect(result.playlist.tracks[0].sourceId).toBe(String(1).padStart(22, '0'));
  });

  it('matches each song to its own upload and marks the rest', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer({ name: 'Cafe', tracks: [song(1, 'Brazil'), song(2)], truncated: false })),
    );
    const result = await importSpotifyLink('3HI23UgK9Vnp085nnHh8jt');
    expect(result.matched).toBe(1);
    expect(result.playlist.tracks[0].youtube?.videoId).toBe('vid000000001');
    expect(result.playlist.tracks[1].youtube).toBeNull();
    expect(result.playlist.tracks[1].matchNote).toMatch(/no YouTube upload/i);
  });

  it('asks the function by playlist id', async () => {
    const fetchMock = vi.fn(async () => answer({ name: 'Cafe', tracks: [song(1)] }));
    vi.stubGlobal('fetch', fetchMock);
    await importSpotifyLink('https://open.spotify.com/playlist/3HI23UgK9Vnp085nnHh8jt?si=abc');
    expect(String((fetchMock.mock.calls[0] as unknown[])?.[0])).toBe(
      '/api/spotify?id=3HI23UgK9Vnp085nnHh8jt',
    );
  });

  it('says a host has no reader instead of calling the playlist broken', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer('<!doctype html><html></html>', 200, 'text/html')));
    await expect(importSpotifyLink('3HI23UgK9Vnp085nnHh8jt')).rejects.toBeInstanceOf(
      LinkTracksUnavailable,
    );
  });

  it('passes on a clear sentence for a private or missing playlist', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer({ error: 'playlist_not_found', hint: 'private' }, 404)),
    );
    await expect(importSpotifyLink('3HI23UgK9Vnp085nnHh8jt')).rejects.toThrow(/no public view/i);
  });

  it('refuses a link that holds no playlist id', async () => {
    await expect(importSpotifyLink('https://example.com/nothing')).rejects.toThrow(/Spotify playlist link/i);
  });
});
