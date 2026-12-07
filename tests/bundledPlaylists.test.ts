import { describe, expect, it } from 'vitest';
import { MAIN_MIX, TATE } from '../src/lib/system';
import { fullPlayerFor } from '../src/lib/fullPlayer';

/**
 * The two bundled playlists are built offline from Audiometa's metadata, which
 * carries no audio, and then matched to the official YouTube upload of every
 * song. A song that matched nothing would sit in the list with no way to hear
 * it, so that is a build failure, not a runtime surprise.
 */
describe('bundled playlists', () => {
  it.each([
    ['the car mix', MAIN_MIX],
    ['Tate McRae — everything', TATE],
  ])('%s gives every song somewhere to play', (_label, playlist) => {
    expect(playlist.tracks.length).toBeGreaterThan(0);
    const stranded = playlist.tracks.filter((track) => !track.playable && !fullPlayerFor(track));
    expect(stranded.map((track) => `${track.title} — ${track.artist}`)).toEqual([]);
  });

  it.each([
    ['the car mix', MAIN_MIX],
    ['Tate McRae — everything', TATE],
  ])('%s keeps one row per recording', (_label, playlist) => {
    expect(new Set(playlist.tracks.map((track) => track.id)).size).toBe(playlist.tracks.length);
  });
});
