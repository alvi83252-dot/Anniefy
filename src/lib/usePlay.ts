import { useCallback } from 'react';
import type { Track } from '../types';
import { usePlayer } from '../store/player';
import { useApp } from '../store/app';
import { useEmbed } from '../store/embed';
import { useFullStream } from '../store/fullStream';

/** Starts playback at `index` inside `tracks` and records it in listening history. */
export function usePlayTracks() {
  const playQueue = usePlayer((state) => state.playQueue);
  const recordPlay = useApp((state) => state.recordPlay);
  const openEmbed = useEmbed((state) => state.open);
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
        if (upgraded) {
          recordPlay(upgraded);
          const queue = tracks.map((track) => (track.id === clicked.id ? upgraded : track));
          playQueue(queue, index, context);
          return;
        }
        // No audio Anniefy may stream: the recording's own platform plays it.
        if (openEmbed(clicked)) return;
        if (clicked.externalUrl) window.open(clicked.externalUrl, '_blank', 'noopener,noreferrer');
        else useApp.getState().notify('This track has no streamable audio here.');
      });
    },
    [playQueue, recordPlay, openEmbed, resolveFull],
  );
}

/** Plays a single track without replacing a longer playlist queue where possible. */
export function usePlaySingle() {
  const playTrack = usePlayer((state) => state.playTrack);
  const recordPlay = useApp((state) => state.recordPlay);
  const openEmbed = useEmbed((state) => state.open);
  const resolveFull = useFullStream((state) => state.resolve);

  return useCallback(
    (track: Track, context = 'Single') => {
      if (track.playable) {
        recordPlay(track);
        playTrack(track, context);
        return;
      }
      void resolveFull(track).then((upgraded) => {
        if (upgraded) {
          recordPlay(upgraded);
          playTrack(upgraded, context);
          return;
        }
        if (openEmbed(track)) return;
        if (track.externalUrl) window.open(track.externalUrl, '_blank', 'noopener,noreferrer');
        else useApp.getState().notify('This track has no streamable audio here.');
      });
    },
    [playTrack, recordPlay, openEmbed, resolveFull],
  );
}
