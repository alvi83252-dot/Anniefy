import { registerPlugin } from '@capacitor/core';
import type { RepeatMode, Track } from '../types';
import { isAndroidApp } from './pwa';

/**
 * Bridge to the native Android playback service (Media3/ExoPlayer).
 *
 * On Android the audio session lives in `PlaybackService`, not in the WebView,
 * so playback, the notification and the lock-screen controls keep working while
 * the app is backgrounded or the screen is off. On the web every call here
 * resolves immediately and the HTML5 engine runs unchanged.
 */
export interface NativeTrack {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  art: string | null;
  url: string;
  durationMs: number;
}

export interface NativeState {
  playing: boolean;
  buffering: boolean;
  positionMs: number;
  durationMs: number;
  /** Index inside the queue that was handed to the service. */
  index: number;
  error: string | null;
}

export interface NativeQueue {
  tracks: NativeTrack[];
  index: number;
  positionMs: number;
  autoplay: boolean;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

interface NativePlaybackPlugin {
  setQueue(options: NativeQueue): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  pauseForVoice(options: { releaseMs: number; volume: number }): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seek(options: { positionMs: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  setShuffle(options: { enabled: boolean }): Promise<void>;
  setRepeat(options: { mode: RepeatMode }): Promise<void>;
  stop(): Promise<void>;
  getState(): Promise<NativeState>;
  addListener(
    eventName: 'state',
    listener: (state: NativeState) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const Plugin = registerPlugin<NativePlaybackPlugin>('NativePlayback');
const available = isAndroidApp();
const listeners = new Set<(state: NativeState) => void>();
let listening = false;

function deliver(state: NativeState): void {
  for (const listener of listeners) listener(state);
}

function listen(): void {
  if (listening || !available) return;
  listening = true;
  void Plugin.addListener('state', deliver).catch(() => {
    listening = false;
  });
}

export function toNativeTrack(track: Track): NativeTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    art: track.art,
    url: track.audioUrl ?? '',
    durationMs: Math.round(track.durationMs),
  };
}

export const nativePlayback = {
  available,

  subscribe(listener: (state: NativeState) => void): () => void {
    if (!available) return () => undefined;
    listeners.add(listener);
    listen();
    return () => {
      listeners.delete(listener);
    };
  },

  setQueue(queue: NativeQueue): Promise<void> {
    if (!available) return Promise.resolve();
    const tracks = queue.tracks.filter((track) => track.url);
    if (tracks.length === 0) return Promise.resolve();
    return Plugin.setQueue({ ...queue, tracks }).catch(() => undefined);
  },

  play(): Promise<void> {
    return available ? Plugin.play().catch(() => undefined) : Promise.resolve();
  },

  pause(): Promise<void> {
    return available ? Plugin.pause().catch(() => undefined) : Promise.resolve();
  },

  /**
   * Steps aside for a DJ line and comes back by itself after `releaseMs`, with
   * the listener's volume restored. The deadline is a native timer, so it still
   * fires when Android throttles the WebView behind a locked screen.
   */
  pauseForVoice(releaseMs: number, volume: number): Promise<void> {
    if (!available) return Promise.resolve();
    return Plugin.pauseForVoice({ releaseMs, volume }).catch(() => undefined);
  },

  next(): Promise<void> {
    return available ? Plugin.next().catch(() => undefined) : Promise.resolve();
  },

  previous(): Promise<void> {
    return available ? Plugin.previous().catch(() => undefined) : Promise.resolve();
  },

  seek(positionMs: number): Promise<void> {
    return available ? Plugin.seek({ positionMs }).catch(() => undefined) : Promise.resolve();
  },

  setVolume(volume: number): Promise<void> {
    return available ? Plugin.setVolume({ volume }).catch(() => undefined) : Promise.resolve();
  },

  setShuffle(enabled: boolean): Promise<void> {
    return available ? Plugin.setShuffle({ enabled }).catch(() => undefined) : Promise.resolve();
  },

  setRepeat(mode: RepeatMode): Promise<void> {
    return available ? Plugin.setRepeat({ mode }).catch(() => undefined) : Promise.resolve();
  },

  stop(): Promise<void> {
    return available ? Plugin.stop().catch(() => undefined) : Promise.resolve();
  },

  /** Re-reads the service state; call when the app returns to the foreground. */
  sync(): Promise<void> {
    if (!available) return Promise.resolve();
    return Plugin.getState()
      .then(deliver)
      .catch(() => undefined);
  },
};
