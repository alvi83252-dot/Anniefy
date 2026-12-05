import type { Track } from '../types';
import { player } from './audio';
import { useApp } from '../store/app';
import { useJam } from '../store/jam';

/**
 * "Add to queue" from anywhere in the app. Inside a jam a guest has no audio
 * of its own, so the track is sent to the host instead of being queued here.
 */
export function queueTrack(track: Track): void {
  const jam = useJam.getState();
  if (jam.role === 'guest') {
    jam.queueTrack(track);
    return;
  }
  if (!track.playable) {
    useApp.getState().notify('That track cannot stream here yet.');
    return;
  }
  player.enqueueLast(track);
  useApp.getState().notify(`“${track.title}” added to the queue`);
}

/** Plays a track immediately after the current one. */
export function playNext(track: Track): void {
  const jam = useJam.getState();
  if (jam.role === 'guest') {
    jam.queueTrack(track);
    return;
  }
  if (!track.playable) {
    useApp.getState().notify('That track cannot stream here yet.');
    return;
  }
  player.enqueue(track);
  useApp.getState().notify(`“${track.title}” plays next`);
}
