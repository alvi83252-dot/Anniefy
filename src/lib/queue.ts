import type { Track } from '../types';
import { player } from './audio';
import { useApp } from '../store/app';
import { useEmbed } from '../store/embed';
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
    // Anniefy holds no licence for this recording, but its own platform does,
    // so open that player rather than dropping the request.
    if (useEmbed.getState().open(track)) {
      useApp.getState().notify(`“${track.title}” plays in ${'its own player'} — that song cannot join the queue.`);
      return;
    }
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
    if (useEmbed.getState().open(track)) {
      useApp.getState().notify(`“${track.title}” plays in its own player — it cannot join the queue.`);
      return;
    }
    useApp.getState().notify('That track cannot stream here yet.');
    return;
  }
  player.enqueue(track);
  useApp.getState().notify(`“${track.title}” plays next`);
}
