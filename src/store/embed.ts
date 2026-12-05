import { create } from 'zustand';
import type { Track } from '../types';
import { player } from '../lib/audio';
import { fullPlayerFor, type FullPlayerProvider } from '../lib/fullPlayer';

interface EmbedStore {
  /** Track currently handed to a platform player, if any. */
  track: Track | null;
  url: string | null;
  provider: FullPlayerProvider | null;
  openUrl: string | null;
  height: number;
  /** The release whose whole-playlist player is showing, if any. */
  releaseId: string | null;
  /** Returns false when the platform has no player for this track. */
  open: (track: Track) => boolean;
  close: () => void;
  /** Shows a release's own player, stopping everything else first. */
  showRelease: (releaseId: string) => void;
  closeRelease: () => void;
}

export const useEmbed = create<EmbedStore>((set) => ({
  track: null,
  url: null,
  provider: null,
  openUrl: null,
  height: 152,
  releaseId: null,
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
      releaseId: null,
    });
    return true;
  },
  close: () => set({ track: null, url: null, provider: null, openUrl: null }),
  showRelease: (releaseId) => {
    // A whole-playlist player covers every song, so the single-track dock and
    // the app's own audio both step aside — never two songs at once.
    player.pause();
    set({ track: null, url: null, provider: null, openUrl: null, releaseId });
  },
  closeRelease: () => set({ releaseId: null }),
}));

// A song the app has no licence to stream is played by its own platform.
player.onNeedsPlatform((track) => useEmbed.getState().open(track));

// One song at a time: an embedded player keeps its own audio running even when
// the app's player is used, so any audio starting here closes it.
player.subscribe((snapshot) => {
  if (!snapshot.playing) return;
  const { track, releaseId } = useEmbed.getState();
  if (track) useEmbed.getState().close();
  if (releaseId) useEmbed.getState().closeRelease();
});
