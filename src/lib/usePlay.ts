import { useCallback } from 'react';
import type { Track } from '../types';
import { usePlayer } from '../store/player';
import { useApp } from '../store/app';
import { useEmbed } from '../store/embed';
import { spotifyEmbedUrl } from './spotifyEmbed';

/** Starts playback at `index` inside `tracks` and records it in listening history. */
export function usePlayTracks() {
  const playQueue = usePlayer((state) => state.playQueue);
  const recordPlay = useApp((state) => state.recordPlay);
  const openEmbed = useEmbed((state) => state.open);

  return useCallback(
    (tracks: readonly Track[], index: number, context: string) => {
      const clicked = tracks[index];
      if (!clicked) return;
      if (!clicked.playable) {
        // No locally licensed audio: play it in-app through Spotify's player.
        if (spotifyEmbedUrl(clicked)) openEmbed(clicked);
        else if (clicked.externalUrl) window.open(clicked.externalUrl, '_blank', 'noopener,noreferrer');
        else useApp.getState().notify('This track has no streamable audio here.');
        return;
      }
      recordPlay(clicked);
      playQueue(tracks, index, context);
    },
    [playQueue, recordPlay, openEmbed],
  );
}

/** Plays a single track without replacing a longer playlist queue where possible. */
export function usePlaySingle() {
  const playTrack = usePlayer((state) => state.playTrack);
  const recordPlay = useApp((state) => state.recordPlay);
  const openEmbed = useEmbed((state) => state.open);
  return useCallback(
    (track: Track, context = 'Single') => {
      if (!track.playable) {
        if (spotifyEmbedUrl(track)) openEmbed(track);
        else if (track.externalUrl) window.open(track.externalUrl, '_blank', 'noopener,noreferrer');
        else useApp.getState().notify('This track has no streamable audio here.');
        return;
      }
      recordPlay(track);
      playTrack(track, context);
    },
    [playTrack, recordPlay, openEmbed],
  );
}
