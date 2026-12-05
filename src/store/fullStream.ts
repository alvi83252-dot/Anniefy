import { create } from 'zustand';
import type { Track } from '../types';
import { fullAudioFor } from '../lib/fullAudio';

interface FullStreamStore {
  /** Id of the song currently being matched to a full upload, if any. */
  resolving: string | null;
  /** Upgrades already found, so pressing play again is instant. */
  upgrades: Record<string, Track>;
  /** Returns the playable version, or null when only the platform has the song. */
  resolve: (track: Track) => Promise<Track | null>;
}

export const useFullStream = create<FullStreamStore>((set, get) => ({
  resolving: null,
  upgrades: {},
  resolve: async (track) => {
    const known = get().upgrades[track.id];
    if (known) return known;

    set({ resolving: track.id });
    try {
      const upgraded = await fullAudioFor(track);
      if (upgraded) set((state) => ({ upgrades: { ...state.upgrades, [track.id]: upgraded } }));
      return upgraded;
    } finally {
      set({ resolving: null });
    }
  },
}));
