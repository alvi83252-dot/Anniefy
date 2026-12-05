import { describe, expect, it } from 'vitest';
import { PREVIEW_MS, toTrack } from '../src/lib/deezer';
import { mergeTracks } from '../src/lib/catalog';
import type { Track } from '../src/types';

const base = {
  id: 908604612,
  readable: true,
  title: 'Blinding Lights',
  duration: 200,
  rank: 984_833,
  preview: 'https://cdnt-preview.dzcdn.net/api/1/1/1/b/2/0/preview.mp3',
  link: 'https://www.deezer.com/track/908604612',
  artist: { id: 4050205, name: 'The Weeknd' },
  album: {
    id: 131_157_652,
    title: 'After Hours',
    cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/1000x1000.jpg',
  },
};

function fixture(id: string, title: string, artist: string, popularity?: number): Track {
  return {
    id,
    source: id.startsWith('deezer:') ? 'deezer' : 'audius',
    sourceId: id,
    title,
    artist,
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs: 30_000,
    genre: null,
    mood: null,
    year: null,
    license: null,
    attribution: null,
    permalink: null,
    externalUrl: null,
    audioUrl: id.startsWith('deezer:') ? 'https://example.com/preview.mp3' : 'https://example.com/full.mp3',
    playable: true,
    popularity,
  };
}

describe('Deezer catalogue', () => {
  it('maps a search hit onto a playable preview track', () => {
    const mapped = toTrack(base);
    expect(mapped?.source).toBe('deezer');
    expect(mapped?.id).toBe('deezer:908604612');
    expect(mapped?.audioUrl).toBe(base.preview);
    expect(mapped?.playable).toBe(true);
    expect(mapped?.durationMs).toBe(PREVIEW_MS);
    expect(mapped?.license).toContain('preview');
    expect(mapped?.albumId).toBe('deezer:131157652');
  });

  it('normalises the popularity rank used for ordering', () => {
    expect(toTrack(base)?.popularity).toBeCloseTo(0.984833, 5);
    expect(toTrack({ ...base, rank: 2_000_000 })?.popularity).toBe(1);
  });

  it('keeps a track without a preview visible but not playable', () => {
    const mapped = toTrack({ ...base, preview: undefined });
    expect(mapped?.playable).toBe(false);
    expect(mapped?.audioUrl).toBeNull();
    expect(mapped?.externalUrl).toBe(base.link);
  });

  it('drops unreadable and empty entries', () => {
    expect(toTrack({ ...base, readable: false })).toBeNull();
    expect(toTrack({ ...base, id: undefined })).toBeNull();
    expect(toTrack(null)).toBeNull();
  });
});

describe('mergeTracks', () => {
  it('keeps the full stream when both catalogues have the same song', () => {
    const audius = fixture('audius:1', 'Blinding Lights', 'The Weeknd');
    const same = fixture('deezer:2', 'Blinding Lights (Remastered 2020)', 'the weeknd');
    const other = fixture('deezer:3', 'Save Your Tears', 'The Weeknd');

    expect(mergeTracks([audius], [same, other]).map((entry) => entry.id)).toEqual([
      'audius:1',
      'deezer:3',
    ]);
  });

  it('keeps remixes and live versions as separate songs', () => {
    const original = fixture('deezer:1', 'Blinding Lights', 'The Weeknd');
    const remix = fixture('deezer:2', 'Blinding Lights (Remix)', 'The Weeknd & ROSALÍA');
    expect(mergeTracks([], [original, remix])).toHaveLength(2);
  });

  it('never duplicates ids and preserves order without a query', () => {
    const first = fixture('audius:1', 'One', 'A');
    const second = fixture('deezer:2', 'Two', 'B');
    expect(mergeTracks([first], [second, first]).map((entry) => entry.id)).toEqual([
      'audius:1',
      'deezer:2',
    ]);
  });

  it('puts the popular real song above covers that match the same words', () => {
    const cover = fixture('audius:1', 'Blinding Lights', 'Random Cover Band');
    const canonical = fixture('deezer:2', 'Blinding Lights', 'The Weeknd', 0.98);

    expect(mergeTracks([cover], [canonical], 'blinding lights').map((entry) => entry.id)[0]).toBe(
      'deezer:2',
    );
  });

  it('floats the exact title above a version of it', () => {
    const cover = fixture('deezer:1', 'Blinding Lights (Piano Version)', 'Flying Fingers', 0.9);
    const original = fixture('deezer:2', 'Blinding Lights', 'The Weeknd', 0.5);

    expect(mergeTracks([], [cover, original], 'blinding lights').map((entry) => entry.id)).toEqual([
      'deezer:2',
      'deezer:1',
    ]);
  });
});
