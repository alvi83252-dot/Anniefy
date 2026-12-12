/**
 * YouTube's official IFrame Player API.
 *
 * The player is YouTube's own: the video, its ads, its branding and its
 * controls all come from YouTube, and nothing here reads, records, downloads or
 * routes the audio anywhere else. This module only loads the API once and gives
 * the app a small typed handle to drive the official player.
 */

export interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  nextVideo(): void;
  previousVideo(): void;
  setVolume(percent: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getPlayerState(): number;
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
}

/** YouTube's documented player states. */
export const YT_PLAYING = 1;
export const YT_BUFFERING = 3;
export const YT_ENDED = 0;

export interface YtEvent {
  target: YtPlayer;
  data: number;
}

export interface YtOptions {
  height: string | number;
  width: string | number;
  videoId?: string;
  host?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YtPlayer }) => void;
    onStateChange?: (event: YtEvent) => void;
    onError?: (event: YtEvent) => void;
  };
}

export interface YtApi {
  Player: new (element: HTMLElement, options: YtOptions) => YtPlayer;
}

declare global {
  interface Window {
    YT?: YtApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const API_URL = 'https://www.youtube.com/iframe_api';
const NOCOOKIE_HOST = 'https://www.youtube-nocookie.com';

let apiPromise: Promise<YtApi | null> | null = null;

/** Loads the IFrame API exactly once, no matter how many players ask for it. */
export function loadYouTubeApi(): Promise<YtApi | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YtApi | null>((resolve) => {
    let settled = false;
    const done = (api: YtApi | null) => {
      if (settled) return;
      settled = true;
      resolve(api);
    };

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      done(window.YT?.Player ? window.YT : null);
    };

    if (!document.querySelector(`script[src="${API_URL}"]`)) {
      const script = document.createElement('script');
      script.src = API_URL;
      script.async = true;
      script.onerror = () => done(null);
      document.head.appendChild(script);
    }

    // A blocked or very slow script must not leave the dock spinning forever.
    window.setTimeout(() => done(window.YT?.Player ? window.YT : null), 8000);
  });

  return apiPromise;
}

/** Where in a player URL the video or playlist lives, if anywhere. */
export interface EmbedTarget {
  videoId: string | null;
  playlistId: string | null;
}

/**
 * Reads the official embed URL the app already builds
 * (`/embed/<video>?…` or `/embed/videoseries?list=<playlist>`) so the API
 * player can take it over without a second, divergent source of truth.
 */
export function embedTarget(url: string | null | undefined): EmbedTarget | null {
  if (!url) return null;
  const value = url.trim();
  const list = value.match(/[?&]list=([A-Za-z0-9_-]{2,})/);
  const video = value.match(/\/embed\/([A-Za-z0-9_-]{6,})/);
  if (video && video[1] !== 'videoseries') {
    return { videoId: video[1], playlistId: list ? list[1] : null };
  }
  if (list) return { videoId: null, playlistId: list[1] };
  return null;
}

/** The player variables the app uses for every YouTube frame. */
export function playerVars(): Record<string, string | number> {
  return {
    autoplay: 1,
    playsinline: 1,
    rel: 0,
    modestbranding: 1,
    enablejsapi: 1,
    origin: typeof window === 'undefined' ? '' : window.location.origin,
  };
}

export const YT_HOST = NOCOOKIE_HOST;

/**
 * What each documented error code means, in words a listener can act on.
 * 2/5/100 are the video's own problem; 101/150 are embedding disabled. Age,
 * region and copyright blocks arrive as 100 or 150, so the last sentence
 * names them instead of inventing a different cause.
 */
export function playerErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'That video id is not valid. Choose another upload from the track menu.';
    case 5:
      return 'This browser could not play the video. Reload the page, then press play again.';
    case 100:
      return 'That video is private, removed or blocked in this region. Choose another upload from the track menu.';
    case 101:
    case 150:
      return 'The rights holder does not allow this video to be embedded. Choose another upload from the track menu.';
    default:
      return 'YouTube could not play this video. It may be age-restricted, blocked by copyright or unavailable here.';
  }
}
