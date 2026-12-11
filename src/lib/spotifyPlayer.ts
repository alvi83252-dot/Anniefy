import type { Track } from '../types';
import { spotifyAccessToken, spotifyTrackId } from './spotify';

/**
 * The Spotify player — Spotify's own Web Playback SDK, driven by the listener's
 * Spotify account.
 *
 * This is the only way to hear Spotify's catalogue inside Anniefy without
 * breaking its rules: the audio is Spotify's, streamed by Spotify, to an account
 * that pays for it. A Premium account therefore gets full songs, no ads and as
 * many skips as the app's queue offers. A free account is refused by Spotify
 * (`account_error`) instead of being pushed an ad or a 30-second preview dressed
 * up as a song — Anniefy then falls back to the track's own platform player.
 *
 * Nothing is downloaded, proxied or re-hosted. The device is named "Anniefy" so
 * it is obvious in Spotify's own device list, and turning the option off
 * disconnects it.
 */

const SDK_SRC = 'https://sdk.scdn.co/spotify-player.js';
const PREF_KEY = 'anniefy.spotify.player.v1';
/** Spotify's device name for this app, shown in its own "Connect to a device". */
const DEVICE_NAME = 'Anniefy';

export type SpotifyPlayerStatus = 'off' | 'idle' | 'loading' | 'ready' | 'error';

export interface SpotifyPlayerState {
  /** Whether the listener turned the option on. */
  enabled: boolean;
  status: SpotifyPlayerStatus;
  /** Spotify's id for this playback device, once it is ready. */
  deviceId: string | null;
  /** A sentence for the Settings page, never a raw SDK error object. */
  message: string | null;
  /** What Spotify reports it is playing, if anything. */
  nowPlaying: { title: string; artist: string } | null;
}

interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(
    event:
      | 'ready'
      | 'not_ready'
      | 'player_state_changed'
      | 'initialization_error'
      | 'authentication_error'
      | 'account_error',
    callback: (payload: never) => void,
  ): boolean;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

interface SdkTrack {
  name: string;
  artists: { name: string }[];
}

interface SdkState {
  paused: boolean;
  track_window: { current_track: SdkTrack | null };
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        volume?: number;
        getOAuthToken: (callback: (token: string) => void) => void;
      }) => SdkPlayer;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === 'on';
  } catch {
    return false;
  }
}

let state: SpotifyPlayerState = {
  enabled: readPref(),
  status: 'off',
  deviceId: null,
  message: null,
  nowPlaying: null,
};

const listeners = new Set<() => void>();
let sdk: SdkPlayer | null = null;
let sdkPromise: Promise<boolean> | null = null;

function setState(patch: Partial<SpotifyPlayerState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** Subscribe for `useSyncExternalStore`; the snapshot is stable between updates. */
export function subscribeSpotifyPlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function spotifyPlayerSnapshot(): SpotifyPlayerState {
  return state;
}

export function spotifyPlayerReady(): boolean {
  return state.enabled && state.status === 'ready' && Boolean(state.deviceId);
}

/** Turns the option on or off. Off disconnects Spotify's device right away. */
export function setSpotifyPlayerEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(PREF_KEY, 'on');
    else localStorage.removeItem(PREF_KEY);
  } catch {
    // Private mode: the choice still holds for this session.
  }
  setState({ enabled, status: enabled ? 'idle' : 'off', message: null, deviceId: null });
  if (!enabled) disconnectSpotifyPlayer();
}

function loadSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Spotify) return Promise.resolve(true);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise<boolean>((resolve) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve(Boolean(window.Spotify));
    const script = document.createElement('script');
    script.src = SDK_SRC;
    script.async = true;
    script.onerror = () => {
      sdkPromise = null;
      resolve(false);
    };
    document.head.append(script);
  });
  return sdkPromise;
}

/**
 * Starts Spotify's player for this tab. Safe to call twice: the second call
 * reuses the connected device.
 */
export async function connectSpotifyPlayer(): Promise<void> {
  if (!state.enabled) return;
  if (state.status === 'ready') return;
  if (state.status === 'loading') return;

  setState({ status: 'loading', message: 'Starting the Spotify player…' });

  const token = await spotifyAccessToken();
  if (!token) {
    setState({
      status: 'error',
      message: 'Connect your Spotify account first — playback needs a Premium account.',
    });
    return;
  }

  const loaded = await loadSdk();
  const sdkCtor = window.Spotify;
  if (!loaded || !sdkCtor) {
    setState({ status: 'error', message: 'Spotify’s player script could not be loaded. Check the connection and try again.' });
    return;
  }

  sdk = new sdkCtor.Player({
    name: DEVICE_NAME,
    volume: 0.8,
    // Called whenever Spotify needs a fresh token, including after an hour.
    getOAuthToken: (callback) => {
      void spotifyAccessToken().then((fresh) => {
        if (fresh) callback(fresh);
      });
    },
  });

  sdk.addListener('ready', (payload: { device_id: string }) => {
    setState({
      status: 'ready',
      deviceId: payload.device_id,
      message: 'Ready — songs with a Spotify link play full length, with no ads and no skip limit.',
    });
  });

  sdk.addListener('not_ready', () => {
    setState({ status: 'idle', deviceId: null, message: 'Spotify went offline. Tap Reconnect to start it again.' });
  });

  sdk.addListener('player_state_changed', (payload: SdkState | null) => {
    const track = payload?.track_window.current_track ?? null;
    setState({
      nowPlaying: track ? { title: track.name, artist: track.artists.map((a) => a.name).join(', ') } : null,
    });
  });

  sdk.addListener('account_error', () => {
    setState({
      status: 'error',
      deviceId: null,
      message: 'Spotify Premium is required for full playback. Without it Spotify refuses to stream, and Anniefy will not fake it — the song goes to its own player instead.',
    });
  });

  sdk.addListener('authentication_error', () => {
    setState({
      status: 'error',
      deviceId: null,
      message: 'Spotify rejected the sign-in. Disconnect and connect again.',
    });
  });

  sdk.addListener('initialization_error', () => {
    setState({
      status: 'error',
      deviceId: null,
      message: 'Spotify’s player could not start in this browser. The song plays in its own platform instead.',
    });
  });

  const ok = await sdk.connect();
  if (!ok) {
    setState({ status: 'error', deviceId: null, message: 'Spotify’s player could not start. Try again in a moment.' });
  }
}

export function disconnectSpotifyPlayer(): void {
  sdk?.disconnect();
  sdk = null;
  setState({
    deviceId: null,
    nowPlaying: null,
    status: state.enabled ? 'idle' : 'off',
    message: null,
  });
}

/** How many songs one hand-off may queue in Spotify at once. */
export const SPOTIFY_RUN_LIMIT = 20;

/**
 * The songs one hand-off gives Spotify: this one, then the songs after it in the
 * set that only Spotify can play, in order.
 *
 * Sending a run instead of a single track is what keeps a set going with the
 * screen off. Spotify's own player advances through the URIs it was given, so no
 * JavaScript has to run between songs — which matters on Android, where a
 * backgrounded WebView is throttled and cannot be relied on to start the next
 * song. The run stops at the first song Anniefy can play itself, because the
 * engine keeps its own queue for those, and at the first song Spotify has no
 * recording for, so the set's order is never broken.
 */
export function spotifyRunUris(track: Track, upcoming: readonly Track[] = []): string[] {
  const uris: string[] = [];
  const seen = new Set<string>();

  const add = (candidate: Track): boolean => {
    const id = spotifyTrackId(candidate);
    if (!id) return false;
    if (seen.has(id)) return true;
    seen.add(id);
    uris.push(`spotify:track:${id}`);
    return true;
  };

  if (!add(track)) return uris;
  for (const next of upcoming) {
    if (uris.length >= SPOTIFY_RUN_LIMIT) break;
    // Anniefy streams this one itself: the engine owns it, so end the run here.
    if (next.playable && next.audioUrl) break;
    if (!add(next)) break;
  }
  return uris;
}

/**
 * Plays a song through Spotify. Returns false when Spotify will not take it, so
 * the caller can fall back to the platform player that does hold the licence.
 * `upcoming` is the rest of the set, so a run of Spotify-only songs is handed
 * over in one call.
 */
export async function playOnSpotify(track: Track, upcoming: readonly Track[] = []): Promise<boolean> {
  const uris = spotifyRunUris(track, upcoming);
  if (uris.length === 0 || !state.deviceId) return false;

  const token = await spotifyAccessToken();
  if (!token) {
    setState({ status: 'error', message: 'The Spotify session expired. Connect again to keep using the Spotify player.' });
    return false;
  }

  try {
    const res = await fetch(
      `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(state.deviceId)}`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris }),
      },
    );
    if (res.ok) {
      void sdk?.resume();
      return true;
    }
    if (res.status === 403) {
      setState({
        status: 'error',
        deviceId: null,
        message: 'Spotify Premium is required for full playback. The song plays in its own platform instead.',
      });
      return false;
    }
    if (res.status === 404) {
      setState({ status: 'idle', deviceId: null, message: 'Spotify lost the device. Reconnect and press play again.' });
      return false;
    }
    setState({ message: `Spotify would not play that song (${res.status}). It goes to its own player instead.` });
    return false;
  } catch {
    setState({ message: 'Spotify could not be reached. The song goes to its own player instead.' });
    return false;
  }
}

/** Stops Spotify's stream when Anniefy's own player takes over. */
export async function pauseSpotifyPlayer(): Promise<void> {
  try {
    await sdk?.pause();
  } catch {
    // Already paused, or disconnected: nothing to stop.
  }
}
