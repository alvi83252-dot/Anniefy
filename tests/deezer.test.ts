import { describe, expect, it } from 'vitest';
import { toTrack } from '../src/lib/deezer';
import { fullPlayerFor } from '../src/lib/fullPlayer';
import { mergeTracks } from '../src/lib/catalog';
import type { Track } from '../src/types';

const base = {
  id: 908604612,
  readable: true,
  title: 'Blinding Lights',
  duration: 200,
  rank: 984_833,
  link: 'https://www.deezer.com/track/908604612',
  artist: { id: 4050205, name: 'The Weeknd' },
  album: {
    id: 131_157_652,
    title: 'After Hours',
    cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/1000x1000.jpg',
  },
};

function fixture(id: string, title: string, artist: string, popularity?: number): Track {
  const isDeezer = id.startsWith('deezer:');
  return {
    id,
    source: isDeezer ? 'deezer' : 'audius',
    sourceId: id,
    title,
    artist,
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs: 200_000,
    genre: null,
    mood: null,
    year: null,
    license: null,
    attribution: null,
    permalink: null,
    externalUrl: null,
    // Deezer songs carry no stream of their own; Audius uploads do.
    audioUrl: isDeezer ? null : 'https://example.com/full.mp3',
    playable: !isDeezer,
    popularity,
  };
}

describe('Deezer catalogue', () => {
  it('maps a search hit with its real running time and no stream of its own', () => {
    const mapped = toTrack(base);
    expect(mapped?.source).toBe('deezer');
    expect(mapped?.id).toBe('deezer:908604612');
    expect(mapped?.audioUrl).toBeNull();
    expect(mapped?.playable).toBe(false);
    expect(mapped?.durationMs).toBe(200_000);
    expect(mapped?.albumId).toBe('deezer:131157652');
    expect(mapped?.license).toContain('Deezer');
  });

  it('hands the song to Deezer’s own player, which serves the whole track', () => {
    const mapped = toTrack(base);
    const target = mapped ? fullPlayerFor(mapped) : null;
    expect(target?.provider).toBe('Deezer');
    expect(target?.url).toBe('https://widget.deezer.com/widget/dark/track/908604612?autoplay=true');
    expect(target?.openUrl).toBe(base.link);
  });

  it('never hands a Spotify import to a Spotify player', () => {
    const id = '4cOdK2wGLETKBW3PvgPWqT';
    const track: Track = {
      ...fixture('audius:1', 'Blinding Lights', 'The Weeknd'),
      id: `spotify:${id}`,
      source: 'spotify',
      sourceId: id,
      externalUrl: `https://open.spotify.com/track/${id}`,
    };
    // Spotify's embed stops at 30 seconds for a signed-out listener, so an
    // import is matched to an open upload and played by Anniefy instead.
    expect(fullPlayerFor(track)).toBeNull();
  });

  it('has no player for a link that belongs to neither platform', () => {
    expect(fullPlayerFor(fixture('audius:1', 'One', 'A'))).toBeNull();
  });

  it('normalises the popularity rank used for ordering', () => {
    expect(toTrack(base)?.popularity).toBeCloseTo(0.984833, 5);
    expect(toTrack({ ...base, rank: 2_000_000 })?.popularity).toBe(1);
  });

  it('keeps every readable song, playable here or not', () => {
    const mapped = toTrack({ ...base, duration: undefined });
    expect(mapped?.playable).toBe(false);
    expect(mapped?.durationMs).toBe(0);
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
    const remix = fixture('deezer:1', 'Blinding Lights (Remix)', 'Flying Fingers', 0.9);
    const original = fixture('deezer:2', 'Blinding Lights', 'The Weeknd', 0.5);

    expect(mergeTracks([], [remix, original], 'blinding lights').map((entry) => entry.id)).toEqual([
      'deezer:2',
      'deezer:1',
    ]);
  });

  it('sinks a sped-up or remixed upload even when it is the more popular one', () => {
    const original = fixture('audius:1', 'Blinding Lights', 'The Weeknd', 0.1);
    const spedUp = fixture('audius:2', 'Blinding Lights (Sped Up)', 'Nightcore Edits', 0.99);

    expect(mergeTracks([spedUp, original], [], 'blinding lights').map((entry) => entry.id)).toEqual([
      'audius:1',
      'audius:2',
    ]);
  });

  it('still finds the remix when that is what was asked for', () => {
    const original = fixture('deezer:1', 'Blinding Lights', 'The Weeknd', 0.9);
    const remix = fixture('deezer:2', 'Blinding Lights (Remix)', 'The Weeknd', 0.4);

    expect(mergeTracks([], [original, remix], 'blinding lights remix').map((entry) => entry.id)).toEqual([
      'deezer:2',
      'deezer:1',
    ]);
  });
});
