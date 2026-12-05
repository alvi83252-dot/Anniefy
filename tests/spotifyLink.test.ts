import { describe, expect, it } from 'vitest';
import { linkedPlaylist, resolveSpotifyLink } from '../src/lib/spotifyLink';

const ID = '3HI23UgK9Vnp085nnHh8jt';

describe('linkedPlaylist', () => {
  it('adds a shared playlist with no tracks and no token', () => {
    const playlist = linkedPlaylist(ID, { title: 'Cafe', cover: 'https://example.com/art.jpg' });
    expect(playlist.id).toBe(`spotify:${ID}`);
    expect(playlist.name).toBe('Cafe');
    expect(playlist.cover).toBe('https://example.com/art.jpg');
    expect(playlist.tracks).toEqual([]);
    expect(playlist.kind).toBe('imported');
    expect(playlist.provider).toContain('plays in Anniefy');
    expect(playlist.externalUrl).toBe(`https://open.spotify.com/playlist/${ID}`);
  });

  it('falls back to a usable name and strips the embed prefix', () => {
    expect(linkedPlaylist(ID).name).toBe('Spotify playlist');
    expect(linkedPlaylist(ID, { title: 'Spotify Embed: Late Night' }).name).toBe('Late Night');
  });
});

describe('resolveSpotifyLink', () => {
  it('rejects a link that is not a playlist', async () => {
    await expect(resolveSpotifyLink('https://example.com/not-a-playlist')).rejects.toThrow(/Spotify playlist link/);
  });

  it('still adds the playlist when the metadata request cannot run', async () => {
    // No network in tests: the fallback path must produce a usable entry.
    const playlist = await resolveSpotifyLink(`https://open.spotify.com/playlist/${ID}?si=abc`);
    expect(playlist.id).toBe(`spotify:${ID}`);
    expect(playlist.name.length).toBeGreaterThan(0);
  });
});
