import { Pause, Play, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../store/player';
import { fmtTime } from '../lib/format';
import {
  YT_BUFFERING,
  YT_ENDED,
  YT_HOST,
  YT_PLAYING,
  embedTarget,
  loadYouTubeApi,
  playerErrorMessage,
  playerVars,
  type YtPlayer,
} from '../lib/youtubeIframe';

interface Props {
  /** Official YouTube embed URL built by `fullPlayerFor` / `releasePlayerFor`. */
  url: string;
  height: number;
  /** A single song advances the app's queue; a playlist advances YouTube's own. */
  mode: 'track' | 'playlist';
  openUrl: string | null;
}

type Status = 'loading' | 'ready' | 'blocked' | 'error';

/**
 * YouTube's player has no background service, so a locked screen, a killed
 * WebView or a page refresh rebuilds it from zero. Keeping the last second of
 * the current video means the listener comes back to the same place instead of
 * the start of the song. A position older than fifteen minutes is ignored, so a
 * song played again later still starts at its beginning.
 */
const POSITION_KEY = 'anniefy.youtube.position.v1';

interface SavedPosition {
  videoId: string;
  seconds: number;
  at: number;
}

function readPosition(videoId: string | null): number | null {
  if (!videoId) return null;
  try {
    const raw = localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedPosition>;
    if (saved.videoId !== videoId || typeof saved.seconds !== 'number' || typeof saved.at !== 'number') return null;
    if (Date.now() - saved.at > 15 * 60_000) return null;
    return saved.seconds > 3 ? saved.seconds : null;
  } catch {
    return null;
  }
}

function savePosition(videoId: string | null, seconds: number): void {
  if (!videoId || !Number.isFinite(seconds) || seconds <= 0) return;
  try {
    localStorage.setItem(POSITION_KEY, JSON.stringify({ videoId, seconds, at: Date.now() } satisfies SavedPosition));
  } catch {
    // Private mode or a full quota: the song simply starts from the top.
  }
}

function clearPosition(videoId: string | null): void {
  if (!videoId) return;
  try {
    const raw = localStorage.getItem(POSITION_KEY);
    if (raw && (JSON.parse(raw) as Partial<SavedPosition>).videoId === videoId) localStorage.removeItem(POSITION_KEY);
  } catch {
    // Nothing saved, or unreadable: nothing to clear.
  }
}

/**
 * The official YouTube player, kept mounted in the running app's dock so a song
 * survives navigation between pages. Playback is YouTube's own: this component
 * never touches the media stream, only the documented player methods.
 */
export function YouTubeDockPlayer({ url, height, mode, openUrl }: Props) {
  const volume = usePlayer((state) => state.volume);
  const setVolume = usePlayer((state) => state.setVolume);
  const next = usePlayer((state) => state.next);
  const prev = usePlayer((state) => state.prev);
  const target = embedTarget(url);
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YtPlayer | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [progressMs, setProgressMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  /** Bumped by "Try again" so the frame is rebuilt without a reload. */
  const [attempt, setAttempt] = useState(0);
  /** Last position written to storage, so the ticker writes every few seconds. */
  const savedAtRef = useRef(0);

  const videoId = target?.videoId ?? null;
  const playlistId = target?.playlistId ?? null;

  useEffect(() => {
    let cancelled = false;
    let player: YtPlayer | null = null;
    const container = hostRef.current;
    setStatus('loading');
    setMessage(null);
    setPlaying(false);
    setProgressMs(0);
    setDurationMs(0);
    if (!container || (!videoId && !playlistId)) {
      setStatus('error');
      setMessage('This link does not point at a YouTube video or playlist.');
      return;
    }

    // The API replaces the element it is given, so each player gets its own.
    const mount = document.createElement('div');
    container.replaceChildren(mount);

    void loadYouTubeApi().then((api) => {
      if (cancelled) return;
      if (!api) {
        setStatus('error');
        setMessage('YouTube’s player could not load. Check the connection, then try again.');
        return;
      }
      player = new api.Player(mount, {
        width: '100%',
        height,
        host: YT_HOST,
        ...(videoId ? { videoId } : {}),
        playerVars: playlistId && !videoId
          ? { ...playerVars(), listType: 'playlist', list: playlistId }
          : playerVars(),
        events: {
          onReady: ({ target: ready }) => {
            if (cancelled) return;
            playerRef.current = ready;
            ready.setVolume(Math.round(volume * 100));
            setStatus('ready');
            // Come back to where the song stopped, before the first sound.
            const resumeAt = readPosition(videoId);
            if (resumeAt) {
              ready.seekTo(resumeAt, true);
              savedAtRef.current = resumeAt;
            }
            ready.playVideo();
            // Unmuted autoplay may be refused before any gesture. If YouTube is
            // not playing shortly after asking, offer an explicit tap instead of
            // pretending it started (and instead of starting muted).
            window.setTimeout(() => {
              if (cancelled) return;
              const state = ready.getPlayerState();
              if (state !== YT_PLAYING && state !== YT_BUFFERING) setStatus('blocked');
            }, 1500);
          },
          onStateChange: (event) => {
            if (cancelled) return;
            if (event.data === YT_PLAYING) {
              setPlaying(true);
              setStatus('ready');
            } else if (event.data === YT_ENDED) {
              setPlaying(false);
              // A finished song starts at the top next time, not at its last second.
              clearPosition(videoId);
              // The queue owns the order: the next song replaces this video.
              if (mode === 'track') next();
            } else {
              setPlaying(false);
            }
          },
          onError: (event) => {
            if (cancelled) return;
            setPlaying(false);
            setStatus('error');
            setMessage(playerErrorMessage(event.data));
          },
        },
      });
    });

    return () => {
      cancelled = true;
      playerRef.current = null;
      try {
        player?.destroy();
      } catch {
        // The frame may never have been created.
      }
      container.replaceChildren();
    };
    // Volume is applied in its own effect so changing it never rebuilds the frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, playlistId, height, mode, attempt]);

  // The app's own volume slider drives YouTube's player too.
  useEffect(() => {
    if (status === 'loading' || status === 'error') return;
    try {
      playerRef.current?.setVolume(Math.round(volume * 100));
    } catch {
      // Not ready yet; the onReady handler applies it.
    }
  }, [volume, status]);

  // Progress and duration come from the player itself, once a second.
  useEffect(() => {
    if (status === 'loading' || status === 'error') return;
    const tick = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      try {
        const seconds = player.getCurrentTime();
        const duration = player.getDuration();
        setProgressMs(seconds * 1000);
        setDurationMs(duration * 1000);
        // Write every five seconds, and never keep a position at the very end.
        if (seconds > 0 && (seconds - savedAtRef.current >= 5 || seconds < savedAtRef.current)) {
          savePosition(videoId, duration > 0 && seconds > duration - 2 ? 0 : seconds);
          savedAtRef.current = seconds;
        }
      } catch {
        // The frame may be between videos.
      }
    }, 1000);
    return () => {
      window.clearInterval(tick);
      try {
        const player = playerRef.current;
        if (player) savePosition(videoId, player.getCurrentTime());
      } catch {
        // The player is already gone.
      }
    };
  }, [status, videoId]);

  const togglePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      if (player.getPlayerState() === YT_PLAYING) player.pauseVideo();
      else player.playVideo();
      setStatus('ready');
    } catch {
      setStatus('blocked');
    }
  };

  const toggleMute = () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      if (player.isMuted()) player.unMute();
      else player.mute();
      setMuted(player.isMuted());
    } catch {
      // The frame may still be loading.
    }
  };

  const seek = (ms: number) => {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.seekTo(Math.max(0, ms / 1000), true);
      setProgressMs(ms);
    } catch {
      // Seeking is only available once the video is ready.
    }
  };

  return (
    <div className="relative">
      <div ref={hostRef} className="overflow-hidden bg-black" style={{ height }} />

      {status === 'blocked' ? (
        <button
          type="button"
          onClick={() => {
            setStatus('ready');
            try {
              playerRef.current?.playVideo();
            } catch {
              setStatus('blocked');
            }
          }}
          className="absolute inset-0 grid place-items-center bg-ink/70 text-sm font-medium text-chalk backdrop-blur-sm"
        >
          <span className="flex items-center gap-2 rounded-full border border-mint/50 bg-surface/90 px-4 py-2">
            <Play className="h-4 w-4 fill-chalk" /> Tap to play
          </span>
        </button>
      ) : null}

      {status === 'loading' ? (
        <div className="absolute inset-0 grid place-items-center bg-ink/60 text-xs text-fog">
          Loading YouTube’s player…
        </div>
      ) : null}

      {status === 'error' ? (
        <div className="absolute inset-0 grid place-items-center bg-ink/85 px-6 text-center text-[11px] leading-relaxed text-fog">
          <div className="space-y-2">
            <p>{message}</p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[11px] text-chalk transition hover:border-mint/50"
            >
              <RotateCw className="h-3 w-3" /> Try again
            </button>
          </div>
        </div>
      ) : null}

      {status !== 'error' && durationMs > 0 ? (
        <div className="flex items-center gap-2 px-2 pt-1.5">
          <span className="w-9 shrink-0 text-right text-[10px] tabular-nums text-fog">{fmtTime(progressMs)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(durationMs, 1)}
            step={1000}
            value={Math.min(progressMs, durationMs)}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Seek"
            className="h-1 w-full accent-mint"
          />
          <span className="w-9 shrink-0 text-[10px] tabular-nums text-fog">{fmtTime(durationMs)}</span>
        </div>
      ) : null}

      <div className="flex items-center gap-1 border-t border-line/60 px-2 py-1.5">
        {mode === 'track' ? (
          <button type="button" onClick={prev} aria-label="Previous song" className="grid h-8 w-8 place-items-center rounded-full text-fog transition hover:text-chalk">
            <SkipBack className="h-4 w-4" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause' : 'Play'}
          className="grid h-9 w-9 place-items-center rounded-full bg-chalk text-ink transition hover:bg-white"
        >
          {playing ? <Pause className="h-4 w-4 fill-ink" /> : <Play className="h-4 w-4 fill-ink" />}
        </button>
        {mode === 'track' ? (
          <button type="button" onClick={next} aria-label="Next song" className="grid h-8 w-8 place-items-center rounded-full text-fog transition hover:text-chalk">
            <SkipForward className="h-4 w-4" />
          </button>
        ) : null}

        <button type="button" onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} className="grid h-8 w-8 place-items-center rounded-full text-fog transition hover:text-chalk">
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(event) => setVolume(Number(event.target.value) / 100)}
          aria-label="Volume"
          className="h-1 w-20 accent-mint"
        />
        <span className="ml-auto pr-1 text-[10px] uppercase tracking-wide text-fog">YouTube</span>
        {openUrl ? (
          <a
            href={openUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-full px-2 py-1 text-[11px] font-medium text-mint transition hover:text-chalk"
          >
            Open
          </a>
        ) : null}
      </div>
    </div>
  );
}
