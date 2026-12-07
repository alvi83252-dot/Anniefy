import { describe, expect, it } from 'vitest';
import type { Track } from '../src/types';
import { audioExtension, canDownload } from '../src/lib/offline';
import { fmtBytes } from '../src/lib/format';
import { MAIN_MIX, TATE } from '../src/lib/system';

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: 'audius:abc',
    source: 'audius',
    sourceId: 'abc',
    title: 'Song',
    artist: 'Artist',
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs: 180_000,
    genre: null,
    mood: null,
    year: null,
    license: 'Artist-uploaded · Audius',
    attribution: 'Artist',
    permalink: null,
    externalUrl: null,
    audioUrl: 'https://api.audius.co/v1/tracks/abc/stream?app_name=Anniefy',
    playable: true,
    streamKind: 'full',
    ...overrides,
  };
}

describe('saving songs for offline playback', () => {
  it('accepts a song Anniefy streams itself', () => {
    expect(canDownload(track())).toBe(true);
  });

  it('refuses anything with no audio of its own', () => {
    expect(canDownload(track({ audioUrl: null }))).toBe(false);
    expect(canDownload(track({ playable: false }))).toBe(false);
    expect(canDownload(track({ playable: false, audioUrl: null, streamKind: 'external' }))).toBe(false);
  });

  it('never offers the bundled playlists, which only their platform can serve', () => {
    const bundled = [...TATE.tracks, ...MAIN_MIX.tracks];
    expect(bundled.length).toBeGreaterThan(0);
    expect(bundled.filter(canDownload).map((entry) => entry.title)).toEqual([]);
  });
});

describe('naming a saved file', () => {
  it('takes the extension the source declares', () => {
    expect(audioExtension('audio/mpeg', 'https://host/stream')).toBe('mp3');
    expect(audioExtension('audio/mp4; codecs="mp4a.40.2"', 'https://host/stream')).toBe('m4a');
    expect(audioExtension('audio/ogg', 'https://host/stream')).toBe('ogg');
    expect(audioExtension('audio/flac', 'https://host/stream')).toBe('flac');
  });

  it('falls back to the URL, then to mp3 without spilling a query string', () => {
    expect(audioExtension(null, 'https://host/a/file.m4a?token=1')).toBe('m4a');
    expect(audioExtension(null, 'https://host/stream?format=wav')).toBe('mp3');
    expect(audioExtension('application/octet-stream', 'https://host/stream')).toBe('mp3');
  });
});

describe('sizing the offline library', () => {
  it('reads like a storage figure, not a byte count', () => {
    expect(fmtBytes(0)).toBe('0 MB');
    expect(fmtBytes(900 * 1024)).toBe('900 KB');
    expect(fmtBytes(6.4 * 1024 * 1024)).toBe('6.4 MB');
    expect(fmtBytes(120 * 1024 * 1024)).toBe('120 MB');
    expect(fmtBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.5 GB');
  });
});
