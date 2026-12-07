import { describe, expect, it } from 'vitest';
import { toTrack } from '../src/lib/providers/audiometa';

/**
 * Audiometa is a metadata catalogue: its records are mapped onto the same track
 * shape the rest of the app uses, and the Spotify link is what makes a result
 * playable at all. These cases pin the mapping, not the network.
 */

const base = {
  id: 'amtrk_fTNhDjezRfBA81la',
  name: 'greedy',
  duration_ms: 129686,
  popularity: 88,
  artists: [{ id: 'amart_ZDE8wOpcbainWDKs', name: 'Tate McRae' }],
};

describe('Audiometa records', () => {
  it('uses the Spotify link so the song has somewhere to play', () => {
    const track = toTrack({
      ...base,
      external_urls: { spotify: 'https://open.spotify.com/track/3rUGC1vUpkDG9CZFHMur1t' },
      album: {
        name: 'THINK LATER',
        release_date: '2023-12-08',
        images: [{ url: 'https://i.scdn.co/image/cover' }],
      },
    });

    expect(track).not.toBeNull();
    expect(track?.id).toBe('spotify:3rUGC1vUpkDG9CZFHMur1t');
    expect(track?.source).toBe('spotify');
    expect(track?.album).toBe('THINK LATER');
    expect(track?.year).toBe('2023');
    expect(track?.art).toBe('https://i.scdn.co/image/cover');
    expect(track?.durationMs).toBe(129686);
    expect(track?.artist).toBe('Tate McRae');
  });

  it('keeps a record without a Spotify link as metadata, with nothing to play', () => {
    const track = toTrack({ ...base, external_urls: {} });

    expect(track?.source).toBe('audiometa');
    expect(track?.id).toBe(`audiometa:${base.id}`);
    expect(track?.externalUrl).toBeNull();
    expect(track?.playable).toBe(false);
    expect(track?.streamKind).toBe('external');
  });

  it('never claims a full stream: the catalogue carries no audio', () => {
    const track = toTrack({ ...base, external_urls: { spotify: 'https://open.spotify.com/track/3rUGC1vUpkDG9CZFHMur1t' } });
    expect(track?.audioUrl).toBeNull();
    expect(track?.playable).toBe(false);
  });

  it('falls back to the record images when it has no album', () => {
    const track = toTrack({ ...base, images: [{ url: 'https://cdn.example/cover.jpg' }] });
    expect(track?.art).toBe('https://cdn.example/cover.jpg');
    expect(track?.album).toBeNull();
  });

  it('scales popularity to 0–1 and survives missing fields', () => {
    const track = toTrack({ ...base, popularity: 140, artists: undefined, duration_ms: undefined });
    expect(track?.popularity).toBe(1);
    expect(track?.artist).toBe('Unknown artist');
    expect(track?.durationMs).toBe(0);
  });

  it('rejects a record with no id or no title', () => {
    expect(toTrack({ name: 'Nameless' })).toBeNull();
    expect(toTrack({ id: 'amtrk_x', name: '   ' })).toBeNull();
    expect(toTrack(null)).toBeNull();
  });
});
