import { describe, expect, it } from 'vitest';
import type { Playlist, Track } from '../src/types';
import { decodePlaylistShare, encodePlaylistShare } from '../src/lib/share';
import { CAFE } from '../src/lib/system';

function track(overrides: Partial<Track>): Track {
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
    license: null,
    attribution: null,
    permalink: null,
    externalUrl: null,
    audioUrl: 'https://cdn.example.com/abc.mp3',
    playable: true,
    ...overrides,
  };
}

const playlist: Playlist = {
  id: 'pl_local',
  name: 'Late night',
  description: 'For the walk home',
  cover: 'https://img.example.com/cover.jpg',
  tracks: [
    track({ id: 'audius:abc', source: 'audius', sourceId: 'abc' }),
    track({
      id: 'spotify:xyz',
      source: 'spotify',
      sourceId: 'xyz',
      title: 'Closed door',
      playable: false,
      audioUrl: null,
      externalUrl: 'https://open.spotify.com/track/xyz',
    }),
  ],
  isPublic: false,
  ownerId: 'u_1',
  kind: 'user',
  provider: 'Your library',
  externalUrl: null,
  createdAt: 1,
  updatedAt: 2,
};

describe('playlist share links', () => {
  it('round-trips the playlist through the URL value', async () => {
    const value = await encodePlaylistShare(playlist);
    expect(value.startsWith('v1')).toBe(true);
    expect(value).not.toContain('+');
    expect(value).not.toContain('/');

    const decoded = await decodePlaylistShare(value);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Late night');
    expect(decoded?.description).toBe('For the walk home');
    expect(decoded?.tracks).toHaveLength(2);
    expect(decoded?.tracks[0].id).toBe('audius:abc');
    expect(decoded?.tracks[0].source).toBe('audius');
    expect(decoded?.tracks[0].audioUrl).toBe('https://cdn.example.com/abc.mp3');
    expect(decoded?.tracks[1].playable).toBe(false);
    expect(decoded?.tracks[1].externalUrl).toBe('https://open.spotify.com/track/xyz');
  });

  it('keeps a shared copy separate from the original', async () => {
    const decoded = await decodePlaylistShare(await encodePlaylistShare(playlist));
    expect(decoded?.id).not.toBe('pl_local');
  });

  it('keeps the imported 98-track playlist link small enough to send', async () => {
    const value = await encodePlaylistShare(CAFE);
    expect(value.length).toBeLessThan(24_000);
    const decoded = await decodePlaylistShare(value);
    expect(decoded?.tracks.length).toBe(CAFE.tracks.length);
  });

  it('rejects junk instead of throwing', async () => {
    expect(await decodePlaylistShare('')).toBeNull();
    expect(await decodePlaylistShare('nonsense')).toBeNull();
    expect(await decodePlaylistShare('v1.!!!')).toBeNull();
    expect(await decodePlaylistShare('v2.abc')).toBeNull();
  });
});
