import { describe, expect, it } from 'vitest';
import type { Track } from '../src/types';
import { spotifyTrackId } from '../src/lib/spotify';
import {
  SPOTIFY_RUN_LIMIT,
  setSpotifyPlayerEnabled,
  spotifyPlayerSnapshot,
  spotifyPlayerReady,
  spotifyRunUris,
} from '../src/lib/spotifyPlayer';

function track(patch: Partial<Track>): Track {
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
    audioUrl: 'https://example.test/a.mp3',
    playable: true,
    ...patch,
  };
}

describe('spotifyTrackId', () => {
  it('reads the recording id from an imported song’s Spotify link', () => {
    const id = '4sNG6zQBmtq7M8aeeKJRMQ';
    // A matched song is an Audius upload that kept the Spotify link.
    expect(spotifyTrackId(track({ externalUrl: `https://open.spotify.com/track/${id}` }))).toBe(id);
    expect(spotifyTrackId(track({ externalUrl: `https://open.spotify.com/track/${id}?si=abc` }))).toBe(id);
  });

  it('uses the id of a metadata-only Spotify row', () => {
    expect(spotifyTrackId(track({ source: 'spotify', sourceId: '7yNf9YjeO5JXUE3JEBgnYc', playable: false }))).toBe(
      '7yNf9YjeO5JXUE3JEBgnYc',
    );
  });

  it('falls back to null for a song with no Spotify recording', () => {
    expect(spotifyTrackId(track({ externalUrl: 'https://www.youtube.com/watch?v=zzz111yyy22' }))).toBeNull();
    expect(spotifyTrackId(track({ source: 'spotify', sourceId: 'not-an-id' }))).toBeNull();
  });
});

/** A metadata-only imported row: nothing but Spotify can play it. */
function spotifyOnly(id: string): Track {
  return track({
    id: `spotify:${id}`,
    source: 'spotify',
    sourceId: id,
    externalUrl: `https://open.spotify.com/track/${id}`,
    audioUrl: null,
    playable: false,
  });
}

describe('the run a hand-off gives Spotify', () => {
  it('sends the song and the Spotify-only songs after it, in order', () => {
    const uris = spotifyRunUris(spotifyOnly('aaaaaaaaaaaaaaaaaaaaaa'), [
      spotifyOnly('bbbbbbbbbbbbbbbbbbbbbb'),
      spotifyOnly('cccccccccccccccccccccc'),
    ]);
    expect(uris).toEqual([
      'spotify:track:aaaaaaaaaaaaaaaaaaaaaa',
      'spotify:track:bbbbbbbbbbbbbbbbbbbbbb',
      'spotify:track:cccccccccccccccccccccc',
    ]);
  });

  it('stops at a song Anniefy streams itself, so the engine keeps its queue', () => {
    const uris = spotifyRunUris(spotifyOnly('aaaaaaaaaaaaaaaaaaaaaa'), [
      track({ id: 'audius:own', playable: true, audioUrl: 'https://example.test/own.mp3' }),
      spotifyOnly('bbbbbbbbbbbbbbbbbbbbbb'),
    ]);
    expect(uris).toEqual(['spotify:track:aaaaaaaaaaaaaaaaaaaaaa']);
  });

  it('stops at a song with no Spotify recording, so the order is never broken', () => {
    const uris = spotifyRunUris(spotifyOnly('aaaaaaaaaaaaaaaaaaaaaa'), [
      track({ id: 'ytmusic:x', playable: false, audioUrl: null }),
      spotifyOnly('bbbbbbbbbbbbbbbbbbbbbb'),
    ]);
    expect(uris).toEqual(['spotify:track:aaaaaaaaaaaaaaaaaaaaaa']);
  });

  it('skips a repeated recording instead of queueing it twice', () => {
    const id = 'aaaaaaaaaaaaaaaaaaaaaa';
    const uris = spotifyRunUris(spotifyOnly(id), [spotifyOnly(id), spotifyOnly('bbbbbbbbbbbbbbbbbbbbbb')]);
    expect(uris).toEqual([`spotify:track:${id}`, 'spotify:track:bbbbbbbbbbbbbbbbbbbbbb']);
  });

  it('is empty for a song with no Spotify recording', () => {
    expect(spotifyRunUris(track({ externalUrl: 'https://www.youtube.com/watch?v=zzz' }))).toEqual([]);
  });

  it('caps one hand-off at the run limit', () => {
    const upcoming = Array.from({ length: SPOTIFY_RUN_LIMIT + 5 }, (_, i) =>
      spotifyOnly(`id${String(i).padStart(20, '0')}`),
    );
    expect(spotifyRunUris(spotifyOnly('startaaaaaaaaaaaaaaaaa'), upcoming)).toHaveLength(SPOTIFY_RUN_LIMIT);
  });
});

describe('the Spotify player preference', () => {
  it('starts off and only plays once it is switched on and connected', () => {
    setSpotifyPlayerEnabled(false);
    expect(spotifyPlayerSnapshot().enabled).toBe(false);
    expect(spotifyPlayerSnapshot().status).toBe('off');
    expect(spotifyPlayerReady()).toBe(false);

    setSpotifyPlayerEnabled(true);
    expect(spotifyPlayerSnapshot().enabled).toBe(true);
    expect(spotifyPlayerSnapshot().status).toBe('idle');
    // Switched on is not the same as connected: nothing is handed to Spotify yet.
    expect(spotifyPlayerReady()).toBe(false);

    setSpotifyPlayerEnabled(false);
    expect(spotifyPlayerSnapshot().status).toBe('off');
  });
});
