import { describe, expect, it } from 'vitest';
import { buildIntro, buildOpening, buildSetQuestion, buildSources, defaultSourceId, planDjQueue } from '../src/lib/dj';
import { CAFE } from '../src/lib/system';
import type { LibraryData, Playlist, Track } from '../src/types';

function track(overrides: Partial<Track>): Track {
  return {
    id: `audius:${overrides.sourceId ?? 'x'}`,
    source: 'audius',
    sourceId: overrides.sourceId ?? 'x',
    title: 'Untitled',
    artist: 'Artist',
    artistId: 'audius:a1',
    album: null,
    albumId: null,
    art: null,
    durationMs: 180_000,
    genre: 'Lo-Fi',
    mood: null,
    year: '2026',
    license: 'Artist-uploaded · Audius',
    attribution: 'Artist',
    permalink: null,
    externalUrl: null,
    audioUrl: 'https://example.com/a.mp3',
    playable: true,
    ...overrides,
  };
}

function library(overrides: Partial<LibraryData> = {}): LibraryData {
  return { liked: [], history: [], playlists: [], following: [], ...overrides };
}

const pool: Track[] = [
  track({ sourceId: '1', title: 'Lofi One', artist: 'Nova' }),
  track({ sourceId: '2', title: 'Lofi Two', artist: 'Nova' }),
  track({ sourceId: '3', title: 'Lofi Three', artist: 'Other' }),
  track({ sourceId: '4', title: 'Lofi Four', artist: 'Third' }),
  track({ sourceId: '5', title: 'Unplayable', playable: false, audioUrl: null }),
  track({ sourceId: '1', title: 'Duplicate' }),
];

describe('planDjQueue', () => {
  it('drops songs that cannot stream and duplicate ids', () => {
    const queue = planDjQueue(pool, library(), () => 0.5);
    expect(queue.length).toBe(4);
    expect(queue.every((entry) => entry.playable && entry.audioUrl)).toBe(true);
    expect(new Set(queue.map((entry) => entry.id)).size).toBe(queue.length);
  });

  it('puts favourites in the set and keeps the same artist apart', () => {
    const queue = planDjQueue(pool, library({ liked: [track({ sourceId: '1', artist: 'Nova' })] }), () => 0.1);
    expect(queue.some((entry) => entry.sourceId === '1')).toBe(true);
    for (let i = 1; i < queue.length; i += 1) {
      expect(queue[i].artist).not.toBe(queue[i - 1].artist);
    }
  });

  it('respects the limit', () => {
    expect(planDjQueue(pool, library(), () => 0.5, 2)).toHaveLength(2);
  });

  it('returns nothing when there is nothing streamable', () => {
    expect(planDjQueue([track({ playable: false, audioUrl: null })], library())).toEqual([]);
  });
});

describe('buildSources', () => {
  it('offers the imported Cafe playlist first and only streamable tracks', () => {
    const sources = buildSources(library());
    const cafe = sources.find((source) => source.id === `playlist:${CAFE.id}`);
    expect(cafe).toBeDefined();
    expect(cafe?.tracks.every((entry) => entry.playable && entry.audioUrl)).toBe(true);
    expect(defaultSourceId(sources)).toBe(`playlist:${CAFE.id}`);
  });

  it('offers an imported playlist before its songs are matched to open uploads', () => {
    const imported: Playlist = {
      id: 'spotify:abc',
      name: 'Late night',
      description: '',
      cover: null,
      tracks: [
        track({ id: 'spotify:1', source: 'spotify', sourceId: '1', playable: false, audioUrl: null }),
        track({ id: 'spotify:2', source: 'spotify', sourceId: '2', playable: false, audioUrl: null }),
      ],
      isPublic: false,
      ownerId: null,
      kind: 'imported',
      provider: 'Spotify import',
      externalUrl: null,
      createdAt: 0,
      updatedAt: 0,
    };

    const source = buildSources(library({ playlists: [imported] })).find(
      (entry) => entry.id === 'playlist:spotify:abc',
    );
    expect(source?.imported).toBe(true);
    expect(source?.tracks).toHaveLength(2);
    expect(source?.detail).toContain('matched when the set starts');
  });

  it('asks whether an imported playlist runs in order or mixed', () => {
    const line = buildSetQuestion({ sourceLabel: 'Late night', count: 12, rng: () => 0.1 });
    expect(line).toContain('Late night');
    expect(line).toContain('12');
    expect(line.toLowerCase()).toContain('order');
  });
});

describe('dj lines', () => {
  const lib = library({ liked: [track({ sourceId: '2' })] });

  it('names the playlist and the first song in the opening', () => {
    const first = track({ title: 'Brazil', artist: 'Declan McKenna' });
    const line = buildOpening({ sourceLabel: 'Cafe', first, now: Date.UTC(2026, 0, 1, 20), rng: () => 0.2 });
    expect(line).toContain('Cafe');
    expect(line).toContain('Brazil');
    expect(line).toContain('Declan McKenna');
  });

  it('recaps the previous song and introduces the next', () => {
    const line = buildIntro({
      track: track({ title: 'Second Song', artist: 'New Artist' }),
      previous: track({ title: 'First Song' }),
      sourceLabel: 'Cafe',
      lib,
      rng: () => 0.3,
    });
    expect(line).toContain('First Song');
    expect(line).toContain('Second Song');
    expect(line).toContain('New Artist');
  });

  it('says when a song is saved', () => {
    const line = buildIntro({
      track: track({ sourceId: '2', title: 'Saved One' }),
      previous: null,
      sourceLabel: 'Liked Songs',
      lib,
      rng: () => 0.1,
    });
    expect(line).toContain('saved');
  });
});
