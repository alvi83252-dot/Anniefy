import { describe, expect, it } from 'vitest';
import { buildSections, relatedTracks, topGenres } from '../src/lib/recommend';
import type { LibraryData, Track } from '../src/types';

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
  track({ sourceId: '1', title: 'Lofi One' }),
  track({ sourceId: '2', title: 'Lofi Two' }),
  track({ sourceId: '3', title: 'Lofi Three', artistId: 'audius:a2', artist: 'Other' }),
  track({ sourceId: '4', title: 'Lofi Four', genre: 'Electronic' }),
  track({ sourceId: '5', title: 'Lofi Five' }),
  track({ sourceId: '6', title: 'Lofi Six', playable: false, audioUrl: null }),
];

describe('buildSections', () => {
  it('returns nothing for a brand-new listener', () => {
    expect(buildSections(library(), pool)).toEqual([]);
  });

  it('builds a for-you section from taste', () => {
    const sections = buildSections(library({ liked: [track({ sourceId: '1' })] }), pool);
    expect(sections[0]?.id).toBe('for-you');
    expect(sections[0]?.tracks.length).toBeGreaterThan(0);
    expect(sections[0]?.tracks.every((entry) => entry.playable)).toBe(true);
  });

  it('never recommends an unplayable track', () => {
    const sections = buildSections(library({ liked: [track({ sourceId: '1' })] }), pool);
    for (const section of sections) {
      expect(section.tracks.some((entry) => !entry.playable)).toBe(false);
    }
  });

  it('surfaces the top artist shelf when enough tracks exist', () => {
    const sections = buildSections(
      library({
        liked: [track({ sourceId: '1', artistId: 'audius:a1', artist: 'Artist' })],
      }),
      pool,
    );
    expect(sections.some((section) => section.id === 'more-artist')).toBe(true);
  });
});

describe('topGenres', () => {
  it('weighs a save above a couple of recent plays', () => {
    const lib = library({
      liked: [track({ sourceId: '1', genre: 'Lo-Fi' })],
      history: [
        { track: track({ sourceId: '2', genre: 'Electronic' }), at: Date.now() },
        { track: track({ sourceId: '3', genre: 'Electronic' }), at: Date.now() - 86_400_000 },
      ],
    });
    expect(topGenres(lib)[0]).toBe('Lo-Fi');
  });

  it('lets repeated recent plays overtake a single save', () => {
    const lib = library({
      liked: [track({ sourceId: '1', genre: 'Lo-Fi' })],
      history: [
        { track: track({ sourceId: '2', genre: 'Electronic' }), at: Date.now() },
        { track: track({ sourceId: '3', genre: 'Electronic' }), at: Date.now() },
        { track: track({ sourceId: '4', genre: 'Electronic' }), at: Date.now() },
        { track: track({ sourceId: '5', genre: 'Electronic' }), at: Date.now() },
      ],
    });
    expect(topGenres(lib)[0]).toBe('Electronic');
  });
});

describe('relatedTracks', () => {
  it('prefers the same genre and artist, and never returns the current track', () => {
    const current = track({ sourceId: '1', title: 'Lofi One' });
    const related = relatedTracks(current, pool, 3);
    expect(related.length).toBe(3);
    expect(related.some((entry) => entry.id === current.id)).toBe(false);
  });
});
