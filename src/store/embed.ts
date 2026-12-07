import { create } from 'zustand';
import type { Playlist, Track } from '../types';
import { player } from '../lib/audio';
import { fullPlayerFor, releasePlayerFor, type FullPlayerProvider } from '../lib/fullPlayer';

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

// A song the app has no licence to stream is played by its own platform.
player.onNeedsPlatform((track) => useEmbed.getState().open(track));

// One song at a time: an embedded player keeps its own audio running even when
// the app's player is used, so any audio starting here closes it.
player.subscribe((snapshot) => {
  if (!snapshot.playing) return;
  const { track, release } = useEmbed.getState();
  if (track) useEmbed.getState().close();
  if (release) useEmbed.getState().closeRelease();
});
