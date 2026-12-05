import { create } from 'zustand';
import { player, type PlayerSnapshot } from '../lib/audio';
import { freshTrack } from '../lib/deezer';
import { useApp } from './app';
import type { Track } from '../types';

interface PlayerActions {
  playQueue: (tracks: readonly Track[], startIndex: number, context: string | null) => void;
  playTrack: (track: Track, context?: string | null) => void;
  toggle: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (ms: number) => void;
  setVolume: (volume: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  enqueue: (track: Track) => void;
  enqueueLast: (track: Track) => void;
  removeAt: (index: number) => void;
  clearQueue: () => void;
  dismissError: () => void;
}

export type PlayerStore = PlayerSnapshot & PlayerActions;

const initial = player.snapshot();

export const usePlayer = create<PlayerStore>(() => ({
  ...initial,
  playQueue: (tracks, startIndex, context) => player.playQueue(tracks, startIndex, context),
  playTrack: (track, context = null) => player.playTrack(track, context),
  toggle: () => player.toggle(),
  pause: () => player.pause(),
  next: () => player.next(),
  prev: () => player.prev(),
  seek: (ms) => player.seek(ms),
  setVolume: (volume) => player.setVolume(volume),
  toggleShuffle: () => player.toggleShuffle(),
  cycleRepeat: () => player.cycleRepeat(),
  enqueue: (track) => player.enqueue(track),
  enqueueLast: (track) => player.enqueueLast(track),
  removeAt: (index) => player.removeAt(index),
  clearQueue: () => player.clearQueue(),
  dismissError: () => player.dismissError(),
}));

player.subscribe((snapshot) => usePlayer.setState(snapshot));

// Deezer preview links expire within the hour, so a song saved to a playlist
// earlier points at a dead URL. Resolve a fresh link and keep playing instead
// of skipping the track.
const recovering = new Set<string>();
player.onUnplayable((track) => {
  if (track.source !== 'deezer' || !track.sourceId || recovering.has(track.id)) return false;
  recovering.add(track.id);
  void freshTrack(track.sourceId)
    .then((fresh) => {
      if (!fresh?.audioUrl) {
        useApp.getState().notify(`“${track.title}” is not available right now.`);
        return;
      }
      player.replaceCurrent(fresh);
    })
    .catch(() => useApp.getState().notify(`Could not reach Deezer for “${track.title}”.`))
    .finally(() => recovering.delete(track.id));
  return true;
});
