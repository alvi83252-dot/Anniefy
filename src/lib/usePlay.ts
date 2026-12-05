import { useCallback } from 'react';
import type { Track } from '../types';
import { usePlayer } from '../store/player';
import { useApp } from '../store/app';
import { useFullStream } from '../store/fullStream';

/** Starts playback at `index` inside `tracks` and records it in listening history. */
export function usePlayTracks() {
  const playQueue = usePlayer((state) => state.playQueue);
  const recordPlay = useApp((state) => state.recordPlay);
  const resolveFull = useFullStream((state) => state.resolve);

  return useCallback(
    (tracks: readonly Track[], index: number, context: string) => {
      const clicked = tracks[index];
      if (!clicked) return;
      if (clicked.playable) {
        recordPlay(clicked);
        playQueue(tracks, index, context);
        return;
      }

      // The song may exist here in full as an independent upload. Look for it
      // first, so a mainstream search result plays the whole recording inside
      // Anniefy instead of stopping at the platform's 30-second clip.
      void resolveFull(clicked).then((upgraded) => {
        if (upgraded) recordPlay(upgraded);
        const queue = upgraded ? tracks.map((track) => (track.id === clicked.id ? upgraded : track)) : tracks;
        // Every song stays in the queue. The engine plays the ones it may
        // stream and hands the rest to their own platform's player, one at a
        // time, so the playlist keeps its shape either way.
        playQueue(queue, index, context);
      });
    },
    [playQueue, recordPlay, resolveFull],
  );
}

/** Plays a single track without replacing a longer playlist queue where possible. */
export function usePlaySingle() {
  const playTrack = usePlayer((state) => state.playTrack);
  const recordPlay = useApp((state) => state.recordPlay);
  const resolveFull = useFullStream((state) => state.resolve);

  return useCallback(
    (track: Track, context = 'Single') => {
      if (track.playable) {
        recordPlay(track);
        playTrack(track, context);
        return;
      }
      void resolveFull(track).then((upgraded) => {
        if (upgraded) recordPlay(upgraded);
        playTrack(upgraded ?? track, context);
      });
    },
    [playTrack, recordPlay, resolveFull],
  );
}
