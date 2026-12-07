import { create } from 'zustand';
import type { Track } from '../types';
import { clearOffline, loadOffline, removeOffline, saveOffline, type OfflineEntry } from '../lib/offline';
import { useApp } from './app';

interface OfflineStore {
  /** True once the saved songs have been read back at boot. */
  ready: boolean;
  entries: Record<string, OfflineEntry>;
  /** 0–1 while a song downloads; the key disappears when it finishes. */
  progress: Record<string, number>;

  init: () => Promise<void>;
  save: (track: Track) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
}

export const useOffline = create<OfflineStore>((set, get) => ({
  ready: false,
  entries: {},
  progress: {},

  init: async () => {
    if (get().ready) return;
    const saved = await loadOffline();
    set({ ready: true, entries: Object.fromEntries(saved.map((entry) => [entry.id, entry])) });
  },

  save: async (track) => {
    if (get().entries[track.id] || typeof get().progress[track.id] === 'number') return;
    set((state) => ({ progress: { ...state.progress, [track.id]: 0 } }));
    try {
      const entry = await saveOffline(track, (fraction) =>
        set((state) => ({ progress: { ...state.progress, [track.id]: fraction } })),
      );
      set((state) => {
        const progress = { ...state.progress };
        delete progress[track.id];
        return { entries: { ...state.entries, [track.id]: entry }, progress };
      });
      useApp.getState().notify(`“${track.title}” is saved on this device — it plays with no connection.`);
    } catch (error) {
      set((state) => {
        const progress = { ...state.progress };
        delete progress[track.id];
        return { progress };
      });
      useApp.getState().notify(error instanceof Error ? error.message : 'The download did not finish.');
    }
  },

  remove: async (id) => {
    await removeOffline(id);
    set((state) => {
      const entries = { ...state.entries };
      delete entries[id];
      return { entries };
    });
  },

  clear: async () => {
    await clearOffline();
    set({ entries: {} });
  },
}));
