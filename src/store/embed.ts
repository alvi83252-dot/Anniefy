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
  /** Returns false when the platform has no player for this track. */
  open: (track: Track) => boolean;
  close: () => void;
}

export const useEmbed = create<EmbedStore>((set) => ({
  track: null,
  url: null,
  provider: null,
  openUrl: null,
  height: 152,
  open: (track) => {
    const target = fullPlayerFor(track);
    if (!target) return false;
    // One stream at a time: the local engine waits while the platform plays.
    player.pause();
    set({ track, url: target.url, provider: target.provider, openUrl: target.openUrl, height: target.height });
    return true;
  },
  close: () => set({ track: null, url: null, provider: null, openUrl: null }),
}));

// Streams can expire or be blocked by the network. Rather than skipping a
// track, hand it to the platform's player, which still has the song.
player.onUnplayable((track) => useEmbed.getState().open(track));

// One song at a time: an embedded player keeps its own audio running even when
// the app's player is used, so resuming local playback closes it.
let localWasPlaying = false;
player.subscribe((snapshot) => {
  if (snapshot.playing && !localWasPlaying && useEmbed.getState().track) {
    useEmbed.getState().close();
  }
  localWasPlaying = snapshot.playing;
});
