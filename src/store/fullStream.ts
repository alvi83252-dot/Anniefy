import { create } from 'zustand';
import type { Track } from '../types';
import { fullAudioFor, needsFullAudio, resolveRelease } from '../lib/fullAudio';
import { useApp } from './app';
import { useEmbed } from './embed';
import { usePlayer } from './player';

/** Opening songs checked before a release is handed to its platform's player. */
const PROBE = 3;
/** Missing songs one press fills in, so a 500-song import stays affordable. */
const MAX_LOOKUPS = 30;

interface FullStreamStore {
  /** Id of the song currently being matched to a full upload, if any. */
  resolving: string | null;
  /** Upgrades already found, so pressing play again is instant. */
  upgrades: Record<string, Track>;
  /** Returns the playable version, or null when only the platform has the song. */
  resolve: (track: Track) => Promise<Track | null>;
  /**
   * Plays a whole release: starts with what plays here, then appends the rest
   * as full uploads are found. Falls back to the platform's player only when
   * none of the opening songs exist as an open upload.
   */
  playRelease: (tracks: readonly Track[], context: string) => Promise<void>;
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

  playRelease: async (tracks, context) => {
    const external = tracks.filter(needsFullAudio);
    if (external.length === 0) {
      usePlayer.getState().playQueue(tracks, 0, context);
      return;
    }

    const playsHere = tracks.some((track) => track.playable && track.audioUrl);
    let queue: Track[] = [...tracks];

    if (!playsHere) {
      // Nothing in this release streams yet. Check the opening songs, so a
      // mainstream album still falls back as quickly as a single song would.
      const probe = (await Promise.all(external.slice(0, PROBE).map((track) => fullAudioFor(track)))).filter(
        (track): track is Track => Boolean(track),
      );
      if (probe.length === 0) {
        const first = tracks[0];
        if (first && useEmbed.getState().open(first)) return;
        if (first?.externalUrl) {
          window.open(first.externalUrl, '_blank', 'noopener,noreferrer');
          return;
        }
        useApp.getState().notify('No full version of this release is available here.');
        return;
      }
      const found = new Map(probe.map((track) => [track.id, track]));
      queue = tracks.map((track) => found.get(track.id) ?? track);
      set((state) => ({
        upgrades: { ...state.upgrades, ...Object.fromEntries(probe.map((track) => [track.id, track] as const)) },
      }));
    }

    usePlayer.getState().playQueue(queue, 0, context);
    const started = queue.find((track) => track.playable && track.audioUrl);
    if (started) useApp.getState().recordPlay(started);

    // Fill the rest of the release while it plays, in track order.
    const known = new Set(queue.filter((track) => track.playable && track.audioUrl).map((track) => track.id));
    const remaining = external.filter((track) => !known.has(track.id));
    if (remaining.length === 0) return;

    await resolveRelease(remaining, {
      limit: MAX_LOOKUPS,
      // Stop filling if the listener moved on to something else.
      stillWanted: () => usePlayer.getState().context === context,
      onMatch: (track) => {
        usePlayer.getState().enqueueLast(track);
        set((state) => ({ upgrades: { ...state.upgrades, [track.id]: track } }));
      },
    });
  },
}));
