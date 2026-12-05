import { create } from 'zustand';
import { player, type PlayerSnapshot } from '../lib/audio';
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
  replace: (id: string, track: Track) => void;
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
  replace: (id, track) => player.replace(id, track),
  removeAt: (index) => player.removeAt(index),
  clearQueue: () => player.clearQueue(),
  dismissError: () => player.dismissError(),
}));

player.subscribe((snapshot) => usePlayer.setState(snapshot));
