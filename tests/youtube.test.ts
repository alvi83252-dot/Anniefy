import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../src/types';
import {
  clearYoutubeCache,
  importYoutubePlaylist,
  parseDuration,
  readCredit,
  searchTracks,
  youtubePlaylistId,
  youtubeVideoId,
} from '../src/lib/youtube';
import { fullPlayerFor, releasePlayerFor } from '../src/lib/fullPlayer';

function json(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

const video = (id: string, title: string, channel: string, duration: string) => ({
  id,
  snippet: {
    title,
    channelTitle: channel,
    channelId: `UC${id}`,
    publishedAt: '2020-01-21T18:00:10Z',
    thumbnails: {
      default: { url: `https://i.ytimg.com/vi/${id}/default.jpg` },
      high: { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` },
    },
  },
  contentDetails: { duration },
});

beforeEach(() => {
  vi.stubEnv('VITE_YOUTUBE_API_KEY', 'test-key');
  clearYoutubeCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('reading YouTube durations', () => {
  it('reads the ISO-8601 form the Data API returns', () => {
    expect(parseDuration('PT3M24S')).toBe(204_000);
    expect(parseDuration('PT1H2M3S')).toBe(3_723_000);
    expect(parseDuration('P1DT2H')).toBe(93_600_000);
    expect(parseDuration('PT45.5S')).toBe(45_500);
  });

  it('treats a missing or malformed value as unknown', () => {
    expect(parseDuration(undefined)).toBe(0);
    expect(parseDuration('')).toBe(0);
    expect(parseDuration('soon')).toBe(0);
  });
});

describe('reading an upload’s credit', () => {
  it('takes "Artist - Song" and drops the official-video tags', () => {
    expect(readCredit('The Weeknd - Blinding Lights (Official Video)', 'The Weeknd')).toEqual({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
    });
  });

  it('creates the artist from a Topic channel when the title has no credit', () => {
    expect(readCredit('Blinding Lights', 'The Weeknd - Topic')).toEqual({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
    });
  });

  it('credits the artist from the title, not the lyrics channel that uploaded it', () => {
    expect(readCredit('The Weeknd - Blinding Lights (Lyrics)', '7clouds')).toEqual({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
    });
  });

  it('credits bar-separated uploads the same way', () => {
    expect(readCredit('Taylor Swift | Anti-Hero | Official Lyric Video', 'LYRIVOX')).toEqual({
      title: 'Anti-Hero',
      artist: 'Taylor Swift',
    });
  });

  it('keeps remix and live wording, which identifies a different recording', () => {
    expect(readCredit('The Weeknd - Blinding Lights (Live)', 'The Weeknd').title).toBe('Blinding Lights (Live)');
  });
});

describe('playlist links', () => {
  it('accepts a playlist page, a share link, a watch link and a bare id', () => {
    expect(youtubePlaylistId('https://www.youtube.com/playlist?list=PL123456789abcd')).toBe('PL123456789abcd');
    expect(youtubePlaylistId('https://youtube.com/playlist?list=PL123456789abcd&si=x')).toBe('PL123456789abcd');
    expect(youtubePlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123456789abcd')).toBe(
      'PL123456789abcd',
    );
    expect(youtubePlaylistId('PL123456789abcd')).toBe('PL123456789abcd');
  });

  it('rejects anything that is not a playlist', () => {
    expect(youtubePlaylistId('https://youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(youtubePlaylistId('short')).toBeNull();
  });
});

describe('searching YouTube', () => {
  it('maps a music search into full-length-in-their-player tracks', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/search?')) {
        return json({ items: [{ id: { videoId: 'abc123def45' }, snippet: {} }] });
      }
      return json({
        items: [video('abc123def45', 'The Weeknd - Blinding Lights (Official Video)', 'The Weeknd', 'PT3M22S')],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const tracks = await searchTracks('blinding lights', 5);

    expect(tracks).toHaveLength(1);
    const [track] = tracks;
    expect(track.id).toBe('youtube:abc123def45');
    expect(track.source).toBe('youtube');
    expect(track.title).toBe('Blinding Lights');
    expect(track.artist).toBe('The Weeknd');
    expect(track.durationMs).toBe(202_000);
    expect(track.art).toBe('https://i.ytimg.com/vi/abc123def45/hqdefault.jpg');
    expect(track.externalUrl).toBe('https://www.youtube.com/watch?v=abc123def45');
    // Full song, but played by YouTube: never a stream Anniefy serves itself.
    expect(track.playable).toBe(false);
    expect(track.streamKind).toBe('external');
    expect(track.audioUrl).toBeNull();
    expect(fetchMock.mock.calls[0]?.[0]).toContain('videoCategoryId=10');
  });

  it('asks once for the same search', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/search?')
        ? json({ items: [{ id: { videoId: 'abc123def45' } }] })
        : json({ items: [video('abc123def45', 'Song - Artist', 'Artist', 'PT3M')] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await searchTracks('song', 5);
    await searchTracks('song', 5);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns nothing without a key instead of failing', async () => {
    vi.stubEnv('VITE_YOUTUBE_API_KEY', '');
    expect(await searchTracks('song', 5)).toEqual([]);
  });
});

describe('importing a whole playlist', () => {
  it('reads every page, in order, and skips private entries', async () => {
    const pages: Record<string, unknown> = {
      '': {
        items: [
          { snippet: { title: 'Song One' }, contentDetails: { videoId: 'vid000000001' } },
          { snippet: { title: 'Private video' }, contentDetails: { videoId: 'hidden000001' } },
        ],
        nextPageToken: 'page2',
      },
      page2: { items: [{ snippet: { title: 'Song Two' }, contentDetails: { videoId: 'vid000000002' } }] },
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/playlists?')) {
        return json({
          items: [
            {
              id: 'PL123456789abcd',
              snippet: {
                title: 'Late night drive',
                description: '',
                channelTitle: 'Someone',
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/cover/hqdefault.jpg' } },
              },
              contentDetails: { itemCount: 3 },
            },
          ],
        });
      }
      if (url.includes('/playlistItems?')) {
        const token = new URL(url).searchParams.get('pageToken') ?? '';
        return json(pages[token]);
      }
      return json({
        items: [
          video('vid000000001', 'Artist A - Song One', 'Artist A', 'PT3M'),
          video('vid000000002', 'Artist B - Song Two', 'Artist B', 'PT4M'),
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const progress: number[] = [];
    const imported = await importYoutubePlaylist('https://www.youtube.com/playlist?list=PL123456789abcd', {
      onProgress: (done) => progress.push(done),
    });

    expect(imported.playlist.id).toBe('youtube:PL123456789abcd');
    expect(imported.playlist.kind).toBe('imported');
    expect(imported.playlist.name).toBe('Late night drive');
    expect(imported.playlist.tracks.map((track) => track.title)).toEqual(['Song One', 'Song Two']);
    expect(imported.playlist.tracks.map((track) => track.artist)).toEqual(['Artist A', 'Artist B']);
    expect(imported.total).toBe(2);
    expect(imported.reported).toBe(3);
    // Both pages were fetched, so the report can show the short read.
    const itemCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('/playlistItems?'));
    expect(itemCalls).toHaveLength(2);
    expect(progress.at(-1)).toBe(2);
  });

  it('refuses an account-only list', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(importYoutubePlaylist('https://www.youtube.com/playlist?list=WL')).rejects.toThrow(
      /Watch Later|watch later/,
    );
  });
});

describe('playing through YouTube', () => {
  const track = (overrides: Partial<Track> = {}): Track => ({
    id: 'youtube:abc123def45',
    source: 'youtube',
    sourceId: 'abc123def45',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs: 202_000,
    genre: null,
    mood: null,
    year: '2020',
    license: 'YouTube · full song in YouTube’s official player',
    attribution: 'The Weeknd',
    permalink: 'https://www.youtube.com/watch?v=abc123def45',
    externalUrl: 'https://www.youtube.com/watch?v=abc123def45',
    audioUrl: null,
    playable: false,
    streamKind: 'external',
    ...overrides,
  });

  it('finds the video id on the track or in its link', () => {
    expect(youtubeVideoId(track())).toBe('abc123def45');
    expect(youtubeVideoId(track({ source: 'spotify', sourceId: 'x', externalUrl: 'https://youtu.be/zzz111yyy22' }))).toBe(
      'zzz111yyy22',
    );
  });

  it('opens YouTube’s official player with autoplay', () => {
    const target = fullPlayerFor(track());
    expect(target?.provider).toBe('YouTube');
    expect(target?.url).toContain('youtube-nocookie.com/embed/abc123def45');
    expect(target?.url).toContain('autoplay=1');
  });

  it('plays the upload a Spotify song was matched to', () => {
    const matched = track({
      id: 'spotify:sp0000000000000000000a',
      source: 'spotify',
      sourceId: 'sp0000000000000000000a',
      externalUrl: 'https://open.spotify.com/track/sp0000000000000000000a',
      youtube: {
        videoId: 'zzz111yyy22',
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        art: null,
        durationMs: 202_000,
        variant: null,
      },
    });
    expect(youtubeVideoId(matched)).toBe('zzz111yyy22');
    expect(fullPlayerFor(matched)?.url).toContain('youtube-nocookie.com/embed/zzz111yyy22');
  });

  it('plays a whole imported playlist in YouTube’s player, in order', () => {
    const target = releasePlayerFor({
      id: 'youtube:PL123456789abcd',
      name: 'Late night drive',
      description: '',
      cover: null,
      tracks: [track()],
      isPublic: true,
      ownerId: null,
      kind: 'imported',
      provider: 'YouTube · Someone',
      externalUrl: 'https://www.youtube.com/playlist?list=PL123456789abcd',
      createdAt: 0,
      updatedAt: 0,
    });
    expect(target?.provider).toBe('YouTube');
    expect(target?.url).toContain('videoseries?list=PL123456789abcd');
  });
});
