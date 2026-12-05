import { useCallback } from 'react';
import type { Track } from '../types';
import { usePlayer } from '../store/player';
import { useApp } from '../store/app';

/** Starts playback at `index` inside `tracks` and records it in listening history. */
export function usePlayTracks() {
  const playQueue = usePlayer((state) => state.playQueue);
  const recordPlay = useApp((state) => state.recordPlay);

  return useCallback(
    (tracks: readonly Track[], index: number, context: string) => {
      const clicked = tracks[index];
      if (!clicked) return;
      if (!clicked.playable) {
        if (clicked.externalUrl) window.open(clicked.externalUrl, '_blank', 'noopener,noreferrer');
        else useApp.getState().notify('This track has no streamable audio here.');
        return;
      }
      recordPlay(clicked);
      playQueue(tracks, index, context);
    },
    [playQueue, recordPlay],
  );
}

/** Plays a single track without replacing a longer playlist queue where possible. */
export function usePlaySingle() {
  const playTrack = usePlayer((state) => state.playTrack);
  const recordPlay = useApp((state) => state.recordPlay);
  return useCallback(
    (track: Track, context = 'Single') => {
      if (!track.playable) {
        if (track.externalUrl) window.open(track.externalUrl, '_blank', 'noopener,noreferrer');
        else useApp.getState().notify('This track has no streamable audio here.');
        return;
      }
      recordPlay(track);
      playTrack(track, context);
    },
    [playTrack, recordPlay],
  );
}
