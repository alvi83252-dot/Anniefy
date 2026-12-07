import { create } from 'zustand';
import type { Playlist, Track } from '../types';
import { fullAudioFor, needsFullAudio, resolveRelease } from '../lib/fullAudio';
import { useApp } from './app';
import { useEmbed } from './embed';
import { usePlayer } from './player';

/** Opening songs checked before a release is handed to its platform's player. */
const PROBE = 3;

/** True for a song Anniefy can stream itself right now. */
function streamable(track: Track): boolean {
  return Boolean(track.playable && track.audioUrl);
}

interface FullStreamStore {
  /** Id of the song currently being matched to a full upload, if any. */
  resolving: string | null;
  /** Upgrades already found, so pressing play again is instant. */
  upgrades: Record<string, Track>;
  /** Returns the playable version, or null when only the platform has the song. */
  resolve: (track: Track) => Promise<Track | null>;
  /**
   * Plays a whole release in its own order, with every song in the queue.
   * Songs Anniefy streams start immediately; the others are matched to a full
   * upload while it plays, and any that stay platform-only are handed to that
   * platform's player when they come up. Pass the release itself so a set with
   * nothing streamable opens the platform's whole-playlist player in the app.
   */
  playRelease: (tracks: readonly Track[], context: string, release?: Playlist) => Promise<void>;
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

  playRelease: async (tracks, context, release) => {
    if (tracks.length === 0) return;

    const external = tracks.filter(needsFullAudio);
    if (external.length === 0) {
      usePlayer.getState().playQueue(tracks, 0, context);
      return;
    }

    // Nothing in this release streams from Anniefy at all, so play starts now:
    // the platform's whole-playlist player opens in the app. There is no match
    // left to wait for, and making the listener sit through a search that
    // cannot change the answer is what made "play" feel broken.
    if (release && !tracks.some(streamable) && useEmbed.getState().showRelease(release)) return;

    // Nothing in this release streams yet. Check the opening songs, so a
    // mainstream album still falls back as quickly as a single song would.
    const probe = (await Promise.all(external.slice(0, PROBE).map((track) => fullAudioFor(track)))).filter(
      (track): track is Track => Boolean(track),
    );
    if (probe.length === 0 && !tracks.some(streamable)) {
      // Nothing here streams from Anniefy itself, so the release plays whole in
      // the platform's own player, inside the app — every song, in order, and
      // no new tab to get lost in.
      if (release && useEmbed.getState().showRelease(release)) return;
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
    const queue = tracks.map((track) => found.get(track.id) ?? track);
    if (probe.length > 0) {
      set((state) => ({
        upgrades: { ...state.upgrades, ...Object.fromEntries(probe.map((track) => [track.id, track] as const)) },
      }));
    }

    // The whole release goes into the queue, in its own order: nothing is
    // dropped because Anniefy cannot stream it, and playback starts at the
    // first song that does stream here.
    const start = queue.findIndex(streamable);
    usePlayer.getState().playQueue(queue, start < 0 ? 0 : start, context);
    const started = queue[start];
    if (started) useApp.getState().recordPlay(started);

    // Fill the rest of the release while it plays, in track order, replacing
    // each song in place so the queue and the album stay aligned.
    const remaining = external.filter((track) => !found.has(track.id));
    if (remaining.length === 0) return;

    await resolveRelease(remaining, {
      limit: remaining.length,
      // Stop filling if the listener moved on to something else.
      stillWanted: () => usePlayer.getState().context === context,
      onMatch: (track) => {
        usePlayer.getState().replace(track.id, track);
        set((state) => ({ upgrades: { ...state.upgrades, [track.id]: track } }));
      },
    });
  },
}));
