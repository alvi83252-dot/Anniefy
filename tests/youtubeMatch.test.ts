import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../src/types';

const searchTracks = vi.fn();
const ytmusicSearch = vi.fn();

vi.mock('../src/lib/providers/ytmusic', () => ({
  search: (...args: unknown[]) => ytmusicSearch(...args),
}));

vi.mock('../src/lib/youtube', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/youtube')>();
  return {
    ...actual,
    youtubeEnabled: () => true,
    searchTracks: (...args: unknown[]) => searchTracks(...args),
  };
});

const { clearMatchCache, matchOnYouTube, pickMatch, searchCandidates, variantOf } = await import(
  '../src/lib/youtubeMatch'
);

function spotify(overrides: Partial<Track> = {}): Track {
  return {
    id: 'spotify:abc',
    source: 'spotify',
    sourceId: 'abc',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs: 202_000,
    genre: null,
    mood: null,
    year: null,
    license: 'Spotify',
    attribution: 'The Weeknd',
    permalink: null,
    externalUrl: 'https://open.spotify.com/track/abc',
    audioUrl: null,
    playable: false,
    youtube: null,
    matchNote: null,
    ...overrides,
  };
}

function upload(overrides: Partial<Track> = {}): Track {
  return {
    ...spotify(),
    id: 'ytmusic:vid000000001',
    source: 'ytmusic',
    sourceId: 'vid000000001',
    title: 'Blinding Lights',
    durationMs: 202_000,
    externalUrl: 'https://www.youtube.com/watch?v=vid000000001',
    ...overrides,
  };
}

beforeEach(() => {
  clearMatchCache();
  searchTracks.mockReset();
  ytmusicSearch.mockReset();
});

describe('recognising a different recording', () => {
  it('finds the version word in an upload title', () => {
    expect(variantOf('Blinding Lights (Official Video)')).toBeNull();
    expect(variantOf('Blinding Lights (Live)')).toBe('live');
    expect(variantOf('Blinding Lights - Sped Up')).toBe('sped up');
    expect(variantOf('Blinding Lights (Instrumental)')).toBe('instrumental');
  });
});

describe('picking a match', () => {
  it('accepts the official upload of the same song', () => {
    const match = pickMatch(spotify(), [upload()]);
    expect(match?.videoId).toBe('vid000000001');
    expect(match?.variant).toBeNull();
  });

  it('refuses a remix when the song asked for is the original', () => {
    expect(pickMatch(spotify(), [upload({ title: 'Blinding Lights (Remix)' })])).toBeNull();
  });

  it('refuses a live take and a cover', () => {
    expect(pickMatch(spotify(), [upload({ title: 'Blinding Lights (Live)' })])).toBeNull();
    expect(pickMatch(spotify(), [upload({ title: 'Blinding Lights (Cover)' })])).toBeNull();
  });

  it('keeps a live version when that is what was asked for', () => {
    const live = spotify({ title: 'Blinding Lights (Live)' });
    expect(pickMatch(live, [upload({ title: 'Blinding Lights (Live)' })])?.videoId).toBe('vid000000001');
  });

  it('refuses an upload with a very different running time', () => {
    expect(pickMatch(spotify(), [upload({ durationMs: 340_000 })])).toBeNull();
  });

  it('refuses a different artist', () => {
    expect(pickMatch(spotify(), [upload({ artist: 'Someone Else', title: 'Blinding Lights' })])).toBeNull();
  });

  it('refuses a different song', () => {
    expect(pickMatch(spotify(), [upload({ title: 'Save Your Tears' })])).toBeNull();
  });

  it('prefers the upload that matches artist and title best', () => {
    const match = pickMatch(spotify(), [
      upload({ sourceId: 'vid000000002', title: 'Blinding Lights (Lyrics)', artist: '7clouds' }),
      upload({ sourceId: 'vid000000003', title: 'The Weeknd - Blinding Lights', artist: 'The Weeknd' }),
    ]);
    expect(match?.videoId).toBe('vid000000003');
  });
});

describe('matching a Spotify song', () => {
  it('keeps a match that is already stored, without searching', async () => {
    const stored = spotify({
      youtube: {
        videoId: 'vid000000001',
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        art: null,
        durationMs: 202_000,
        variant: null,
      },
    });
    const result = await matchOnYouTube(stored);
    expect(result.match?.videoId).toBe('vid000000001');
    expect(ytmusicSearch).not.toHaveBeenCalled();
    expect(searchTracks).not.toHaveBeenCalled();
  });

  it('matches through YouTube Music when the function answers', async () => {
    ytmusicSearch.mockResolvedValue([upload()]);
    const result = await matchOnYouTube(spotify());
    expect(result.match?.videoId).toBe('vid000000001');
    expect(searchTracks).not.toHaveBeenCalled();
  });

  it('falls back to the YouTube Data API when the Music function is missing', async () => {
    ytmusicSearch.mockRejectedValue(new Error('responded 404'));
    searchTracks.mockResolvedValue([upload()]);
    const result = await matchOnYouTube(spotify());
    expect(result.match?.videoId).toBe('vid000000001');
    expect(searchTracks).toHaveBeenCalled();
    // The query names the song and its artist, not the album or the app.
    expect(String(searchTracks.mock.calls[0]?.[0])).toBe('Blinding Lights The Weeknd');
  });

  it('reports a reason instead of a fake match when nothing fits', async () => {
    ytmusicSearch.mockResolvedValue([upload({ title: 'Blinding Lights (Remix)' })]);
    const result = await matchOnYouTube(spotify());
    expect(result.match).toBeNull();
    expect(result.reason).toMatch(/no YouTube upload/i);
  });

  it('passes on the quota sentence when YouTube refuses the search', async () => {
    ytmusicSearch.mockRejectedValue(new Error('responded 404'));
    searchTracks.mockRejectedValue(new Error('YouTube’s daily quota is used up.'));
    const result = await matchOnYouTube(spotify());
    expect(result.match).toBeNull();
    expect(result.reason).toMatch(/quota/i);
  });

  it('reuses an answer for half an hour', async () => {
    ytmusicSearch.mockResolvedValue([upload()]);
    await matchOnYouTube(spotify());
    await matchOnYouTube(spotify());
    expect(ytmusicSearch).toHaveBeenCalledTimes(1);
  });
});

describe('searching for a manual match', () => {
  it('returns every candidate so the listener can choose', async () => {
    ytmusicSearch.mockResolvedValue([
      upload({ sourceId: 'vid000000001' }),
      upload({ sourceId: 'vid000000002', title: 'Blinding Lights (Live)' }),
    ]);
    const result = await searchCandidates('Blinding Lights The Weeknd', 8);
    expect(result.problem).toBeNull();
    expect(result.candidates).toHaveLength(2);
  });
});
