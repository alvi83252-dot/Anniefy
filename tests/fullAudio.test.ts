import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../src/types';

const heard = vi.hoisted(() => ({
  audius: vi.fn(),
  archive: vi.fn(),
  commons: vi.fn(),
  jamendo: vi.fn(),
}));

vi.mock('../src/lib/audius', () => ({ searchTracks: heard.audius }));
vi.mock('../src/lib/providers/archive', () => ({ search: heard.archive }));
vi.mock('../src/lib/providers/wikimedia', () => ({ search: heard.commons }));
vi.mock('../src/lib/providers/jamendo', () => ({ search: heard.jamendo }));

import { clearFullAudioCache, fullAudioFor, needsFullAudio, resolvePlaylist, resolveRelease } from '../src/lib/fullAudio';

function song(overrides: Partial<Track> = {}): Track {
  return {
    id: 'deezer:100',
    source: 'deezer',
    sourceId: '100',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    artistId: null,
    album: 'After Hours',
    albumId: null,
    art: 'https://cdn.example/cover.jpg',
    durationMs: 200_000,
    genre: null,
    mood: null,
    year: '2020',
    license: 'Deezer · 30-second preview until you sign in',
    attribution: 'The Weeknd',
    permalink: 'https://www.deezer.com/track/100',
    externalUrl: 'https://www.deezer.com/track/100',
    audioUrl: null,
    playable: false,
    streamKind: 'external',
    popularity: 0.9,
    ...overrides,
  };
}

function upload(overrides: Partial<Track> = {}): Track {
  return song({
    id: 'audius:abc',
    source: 'audius',
    sourceId: 'abc',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    durationMs: 201_000,
    audioUrl: 'https://api.audius.co/v1/tracks/abc/stream?app_name=Anniefy',
    playable: true,
    streamKind: 'full',
    license: 'Audius · artist upload',
    permalink: 'https://audius.co/theweeknd/blinding-lights',
    externalUrl: null,
    ...overrides,
  });
}

beforeEach(() => {
  clearFullAudioCache();
  for (const source of Object.values(heard)) source.mockReset();
  heard.audius.mockResolvedValue([]);
  heard.archive.mockResolvedValue({ tracks: [], total: null });
  heard.commons.mockResolvedValue({ tracks: [], total: null });
  heard.jamendo.mockResolvedValue({ tracks: [], total: null });
});

describe('finding the whole recording for a platform-only song', () => {
  it('plays the full independent upload while keeping the song’s own identity', async () => {
    heard.audius.mockResolvedValue([upload()]);

    const upgraded = await fullAudioFor(song());

    expect(upgraded).not.toBeNull();
    expect(upgraded?.id).toBe('deezer:100');
    expect(upgraded?.source).toBe('deezer');
    expect(upgraded?.title).toBe('Blinding Lights');
    expect(upgraded?.artist).toBe('The Weeknd');
    expect(upgraded?.art).toBe('https://cdn.example/cover.jpg');
    expect(upgraded?.permalink).toBe('https://www.deezer.com/track/100');
    expect(upgraded?.audioUrl).toBe(upload().audioUrl);
    expect(upgraded?.playable).toBe(true);
    expect(upgraded?.streamKind).toBe('full');
    expect(upgraded?.durationMs).toBe(201_000);
    expect(upgraded?.license).toBe('Audius · artist upload');
  });

  it('plays an Internet Archive upload when Audius has nothing', async () => {
    heard.archive.mockResolvedValue({
      tracks: [upload({ id: 'archive:x', source: 'archive', audioUrl: 'https://archive.org/download/x/y.mp3', license: 'Internet Archive · CC BY' })],
      total: 1,
    });

    const upgraded = await fullAudioFor(song());
    expect(upgraded?.audioUrl).toBe('https://archive.org/download/x/y.mp3');
    expect(upgraded?.license).toBe('Internet Archive · CC BY');
  });

  it('refuses an archive.org copy with no real licence', async () => {
    heard.archive.mockResolvedValue({
      tracks: [
        upload({
          id: 'archive:ripped',
          source: 'archive',
          audioUrl: 'https://archive.org/download/ripped/01.%20Blinding%20Lights.mp3',
          license: 'Internet Archive · Open licence · see the item page',
        }),
      ],
      total: 1,
    });
    await expect(fullAudioFor(song())).resolves.toBeNull();
  });

  it('never swaps in a different artist’s version', async () => {
    heard.audius.mockResolvedValue([upload({ artist: 'Zaza' })]);
    await expect(fullAudioFor(song())).resolves.toBeNull();
  });

  it('never swaps in a remix, sped-up or live version of the song', async () => {
    heard.audius.mockResolvedValue([upload({ title: 'Blinding Lights (Sped Up)' })]);
    await expect(fullAudioFor(song())).resolves.toBeNull();
  });

  it('accepts a variant when the song asked for is that variant', async () => {
    heard.audius.mockResolvedValue([upload({ title: 'Blinding Lights (Live)' })]);
    const live = song({ title: 'Blinding Lights (Live)' });
    await expect(fullAudioFor(live)).resolves.not.toBeNull();
  });

  it('never swaps in a version with a different running time', async () => {
    heard.audius.mockResolvedValue([upload({ durationMs: 263_000 })]);
    await expect(fullAudioFor(song())).resolves.toBeNull();
  });

  it('leaves a song alone when no full upload exists', async () => {
    await expect(fullAudioFor(song())).resolves.toBeNull();
    expect(heard.audius.mock.calls[0]?.[0]).toBe('Blinding Lights The Weeknd');
    expect(heard.archive).toHaveBeenCalledTimes(1);
    expect(heard.commons).toHaveBeenCalledTimes(1);
    expect(heard.jamendo).toHaveBeenCalledTimes(1);
  });

  it('asks once per song, then answers from the cache', async () => {
    heard.audius.mockResolvedValue([upload()]);
    await fullAudioFor(song());
    await fullAudioFor(song());
    expect(heard.audius).toHaveBeenCalledTimes(1);
  });
});

describe('filling a whole release', () => {
  const slide = () => song({ id: 'deezer:200', title: 'Slide', artist: 'Connor Price', durationMs: 127_000 });
  const stay = () => song({ id: 'deezer:201', title: 'Stay', artist: 'The Kid LAROI', durationMs: 141_000 });

  it('looks up only the platform-only songs, in track order, and reports each match', async () => {
    heard.audius.mockImplementation(async (query: string) =>
      query.startsWith('Slide')
        ? [
            upload({
              id: 'audius:slide',
              sourceId: 'slide',
              title: 'Slide',
              artist: 'Connor Price',
              durationMs: 127_000,
              audioUrl: 'https://api.audius.co/v1/tracks/slide/stream',
            }),
          ]
        : [],
    );

    const reported: string[] = [];
    const found = await resolveRelease([upload(), slide(), stay()], {
      onMatch: (track) => reported.push(track.title),
    });

    expect(found.map((track) => track.title)).toEqual(['Slide']);
    expect(reported).toEqual(['Slide']);
    expect(heard.audius.mock.calls.map((call) => call[0])).toEqual(['Slide Connor Price', 'Stay The Kid LAROI']);
  });

  it('stops filling as soon as the listener moved on', async () => {
    const found = await resolveRelease([slide()], { stillWanted: () => false });
    expect(found).toEqual([]);
    expect(heard.audius).not.toHaveBeenCalled();
  });

  it('caps how many songs one press looks up', async () => {
    await resolveRelease([slide(), stay()], { limit: 1 });
    expect(heard.audius).toHaveBeenCalledTimes(1);
  });
});

describe('turning an imported playlist into a set that plays here', () => {
  const slide = () => song({ id: 'deezer:200', title: 'Slide', artist: 'Connor Price', durationMs: 127_000 });
  const stay = () => song({ id: 'deezer:201', title: 'Stay', artist: 'The Kid LAROI', durationMs: 141_000 });

  it('keeps the playlist’s order, drops songs with no open upload, and reports progress', async () => {
    heard.audius.mockImplementation(async (query: string) =>
      query.startsWith('Slide')
        ? [
            upload({
              id: 'audius:slide',
              sourceId: 'slide',
              title: 'Slide',
              artist: 'Connor Price',
              durationMs: 127_000,
              audioUrl: 'https://api.audius.co/v1/tracks/slide/stream',
            }),
          ]
        : [],
    );

    const seen: string[] = [];
    const played: string[] = [];
    const result = await resolvePlaylist([stay(), upload(), slide()], {
      onProgress: (done, total) => seen.push(`${done}/${total}`),
      onMatch: (track) => played.push(track.title),
    });

    expect(result.tracks.map((track) => track.title)).toEqual(['Blinding Lights', 'Slide']);
    expect(result.missing.map((track) => track.title)).toEqual(['Stay']);
    expect(played).toEqual(['Slide']);
    expect(seen[seen.length - 1]).toBe('2/2');
  });

  it('returns nothing playable when no song has an open upload', async () => {
    const result = await resolvePlaylist([slide(), stay()]);
    expect(result.tracks).toEqual([]);
    expect(result.missing.map((track) => track.title)).toEqual(['Slide', 'Stay']);
  });
});

describe('songs Anniefy already streams', () => {
  it('needs no lookup and no provider is queried', async () => {
    expect(needsFullAudio(upload())).toBe(false);
    await expect(fullAudioFor(upload())).resolves.toBeNull();
    expect(heard.audius).not.toHaveBeenCalled();
  });
});
