import { create } from 'zustand';
import type { Playlist, Track } from '../types';
import { player } from '../lib/audio';
import { fullPlayerFor, releasePlayerFor, type FullPlayerProvider } from '../lib/fullPlayer';
import { pauseSpotifyPlayer, playOnSpotify, spotifyPlayerReady } from '../lib/spotifyPlayer';
import { spotifyTrackId } from '../lib/spotify';

export interface ReleasePlayer {
  /** The playlist whose whole-player is showing. */
  id: string;
  name: string;
  count: number;
  provider: FullPlayerProvider;
  url: string;
  openUrl: string | null;
  height: number;
}

interface EmbedStore {
  /** Track currently handed to a platform player, if any. */
  track: Track | null;
  url: string | null;
  provider: FullPlayerProvider | null;
  openUrl: string | null;
  height: number;
  /** The release whose whole-playlist player is showing, if any. */
  release: ReleasePlayer | null;
  /** Returns false when the platform has no player for this track. */
  open: (track: Track) => boolean;
  close: () => void;
  /** Shows a release's own player in the app; false when the platform has none. */
  showRelease: (playlist: Playlist) => boolean;
  closeRelease: () => void;
}

export const useEmbed = create<EmbedStore>((set) => ({
  track: null,
  url: null,
  provider: null,
  openUrl: null,
  height: 152,
  release: null,
  open: (track) => {
    const target = fullPlayerFor(track);
    if (!target) return false;
    // One stream at a time: the app's engine stops, and any release player is
    // unmounted, before this one opens.
    player.pause();
    set({
      track,
      url: target.url,
      provider: target.provider,
      openUrl: target.openUrl,
      height: target.height,
      release: null,
    });
    return true;
  },
  close: () => set({ track: null, url: null, provider: null, openUrl: null }),
  showRelease: (playlist) => {
    const target = releasePlayerFor(playlist);
    if (!target) return false;
    // A whole-playlist player covers every song, so the single-track dock and
    // the app's own audio both step aside — never two songs at once.
    player.pause();
    set({
      track: null,
      url: null,
      provider: null,
      openUrl: null,
      release: {
        id: playlist.id,
        name: playlist.name,
        count: playlist.tracks.length,
        provider: target.provider,
        url: target.url,
        openUrl: target.openUrl,
        height: target.height,
      },
    });
    return true;
  },
  closeRelease: () => set({ release: null }),
}));

/**
 * A song the app has no licence to stream is played by its own platform. When
 * the listener has switched on the Spotify player and it is connected, a song
 * that names its Spotify recording goes there first — full length on the
 * listener's own account — and only falls back to the embedded platform player
 * when Spotify refuses. The Spotify-only songs that follow go with it as one
 * run, so Spotify advances through them itself and the set keeps playing while
 * the app is in the background.
 */
player.onNeedsPlatform((track, upcoming) => {
  if (spotifyPlayerReady() && spotifyTrackId(track)) {
    // Nothing is left playing here first: the engine stops before the hand-off.
    useEmbed.getState().close();
    useEmbed.getState().closeRelease();
    void playOnSpotify(track, upcoming).then((played) => {
      if (!played) useEmbed.getState().open(track);
    });
    return true;
  }
  return useEmbed.getState().open(track);
});

// One song at a time: an embedded player keeps its own audio running even when
// the app's player is used, so any audio starting here closes it — and stops
// Spotify's stream too.
player.subscribe((snapshot) => {
  if (!snapshot.playing) return;
  void pauseSpotifyPlayer();
  const { track, release } = useEmbed.getState();
  if (track) useEmbed.getState().close();
  if (release) useEmbed.getState().closeRelease();
});
