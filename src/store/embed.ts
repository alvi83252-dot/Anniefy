import { create } from 'zustand';
import type { Track } from '../types';
import { player } from '../lib/audio';
import { spotifyEmbedUrl } from '../lib/spotifyEmbed';

interface EmbedStore {
  /** Track currently handed to Spotify's embedded player, if any. */
  track: Track | null;
  url: string | null;
  open: (track: Track) => void;
  close: () => void;
}

export const useEmbed = create<EmbedStore>((set) => ({
  track: null,
  url: null,
  open: (track) => {
    const url = spotifyEmbedUrl(track);
    if (!url) return;
    // One stream at a time: the local engine waits while Spotify's player runs.
    player.pause();
    set({ track, url });
  },
  close: () => set({ track: null, url: null }),
}));

// Spotify previews expire and some networks block Apple's audio host. Rather
// than skipping a track, hand it to Spotify's player, which still has the song.
player.onUnplayable((track) => {
  if (!spotifyEmbedUrl(track)) return false;
  useEmbed.getState().open(track);
  return true;
});
