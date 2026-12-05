import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ExternalLink,
  ListMusic,
  Pause,
  Play,
  QrCode,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { fmtTime } from '../lib/format';
import { toPathId } from '../lib/ids';
import { usePlayer } from '../store/player';
import { Cover, LikeButton } from './ui';

export function QueueList({ compact = false }: { compact?: boolean }) {
  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const context = usePlayer((state) => state.context);
  const playQueue = usePlayer((state) => state.playQueue);
  const removeAt = usePlayer((state) => state.removeAt);

  if (queue.length === 0) {
    return <p className="px-2 py-6 text-sm text-fog">Nothing queued. Play something and it will show up here.</p>;
  }

  const upNext = queue.slice(index + 1);

  return (
    <div className="space-y-4">
      {index >= 0 && queue[index] ? (
        <div>
          <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-fog">Now playing</p>
          <QueueEntry
            track={queue[index]}
            active
            onPlay={() => playQueue(queue, index, context ?? 'Queue')}
            compact={compact}
          />
        </div>
      ) : null}

      <div>
        <div className="mb-2 flex items-center justify-between px-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-fog">Next up</p>
          <span className="text-[11px] text-fog">{upNext.length}</span>
        </div>
        {upNext.length === 0 ? (
          <p className="px-2 pb-2 text-sm text-fog">The queue ends here.</p>
        ) : (
          <div className="space-y-0.5">
            {upNext.map((track, offset) => {
              const position = index + 1 + offset;
              return (
                <QueueEntry
                  key={`${track.id}-${position}`}
                  track={track}
                  onPlay={() => playQueue(queue, position, context ?? 'Queue')}
                  onRemove={() => removeAt(position)}
                  compact={compact}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function QueueEntry({
  track,
  active = false,
  onPlay,
  onRemove,
  compact,
}: {
  track: { id: string; title: string; artist: string; art: string | null; durationMs: number };
  active?: boolean;
  onPlay: () => void;
  onRemove?: () => void;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'group flex items-center gap-2 rounded-xl px-1.5 py-1.5 transition hover:bg-raised',
        active && 'bg-raised/70',
      )}
    >
      <button type="button" onClick={onPlay} aria-label={`Play ${track.title}`} className="relative">
        <Cover src={track.art} alt={track.title} className={compact ? 'h-9 w-9' : 'h-10 w-10'} rounded="rounded-lg" />
        <span className="absolute inset-0 grid place-items-center rounded-lg bg-ink/60 opacity-0 transition group-hover:opacity-100">
          <Play className="h-3.5 w-3.5 fill-chalk text-chalk" />
        </span>
      </button>
      <button type="button" onClick={onPlay} className="min-w-0 flex-1 text-left">
        <span className={cn('block truncate text-sm', active ? 'text-mint' : 'text-chalk')}>{track.title}</span>
        <span className="block truncate text-xs text-fog">{track.artist}</span>
      </button>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${track.title} from queue`}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-fog opacity-0 transition hover:text-pink group-hover:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function ProgressBar() {
  const progressMs = usePlayer((state) => state.progressMs);
  const durationMs = usePlayer((state) => state.durationMs);
  const current = usePlayer((state) => state.current);
  const seek = usePlayer((state) => state.seek);

  const duration = durationMs || current?.durationMs || 0;
  const progress = Math.min(progressMs, duration || progressMs);

  return (
    <div className="w-full">
      <input
        type="range"
        min={0}
        max={Math.max(duration, 1)}
        step={1000}
        value={progress}
        aria-label="Seek"
        onChange={(event) => seek(Number(event.target.value))}
        className="h-1 w-full cursor-pointer appearance-none rounded-full"
        style={{
          background: `linear-gradient(to right, #a78bfa ${duration ? (progress / duration) * 100 : 0}%, #262632 ${
            duration ? (progress / duration) * 100 : 0
          }%)`,
        }}
      />
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-fog">
        <span>{fmtTime(progress)}</span>
        <span>{duration ? fmtTime(duration) : '--:--'}</span>
      </div>
    </div>
  );
}

function Controls({ large = false }: { large?: boolean }) {
  const playing = usePlayer((state) => state.playing);
  const toggle = usePlayer((state) => state.toggle);
  const next = usePlayer((state) => state.next);
  const prev = usePlayer((state) => state.prev);
  const shuffle = usePlayer((state) => state.shuffle);
  const repeat = usePlayer((state) => state.repeat);
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);
  const cycleRepeat = usePlayer((state) => state.cycleRepeat);

  const iconSize = large ? 'h-6 w-6' : 'h-5 w-5';

  return (
    <div className="flex items-center justify-center gap-2 sm:gap-4">
      <button
        type="button"
        onClick={toggleShuffle}
        aria-pressed={shuffle}
        aria-label="Shuffle"
        title={shuffle ? 'Shuffle on' : 'Shuffle off'}
        className={cn('grid h-9 w-9 place-items-center rounded-full transition hover:bg-raised', shuffle ? 'text-mint' : 'text-fog')}
      >
        <Shuffle className={large ? 'h-5 w-5' : 'h-4 w-4'} />
      </button>
      <button
        type="button"
        onClick={prev}
        aria-label="Previous track"
        className="grid h-9 w-9 place-items-center rounded-full text-chalk transition hover:bg-raised"
      >
        <SkipBack className={cn(iconSize, 'fill-chalk')} />
      </button>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause' : 'Play'}
        className={cn(
          'grid place-items-center rounded-full bg-chalk text-ink shadow-lg transition hover:scale-105 active:scale-95',
          large ? 'h-16 w-16' : 'h-11 w-11',
        )}
      >
        {playing ? (
          <Pause className={cn(large ? 'h-7 w-7' : 'h-5 w-5', 'fill-ink')} />
        ) : (
          <Play className={cn(large ? 'h-7 w-7' : 'h-5 w-5', 'translate-x-[1px] fill-ink')} />
        )}
      </button>
      <button
        type="button"
        onClick={next}
        aria-label="Next track"
        className="grid h-9 w-9 place-items-center rounded-full text-chalk transition hover:bg-raised"
      >
        <SkipForward className={cn(iconSize, 'fill-chalk')} />
      </button>
      <button
        type="button"
        onClick={cycleRepeat}
        aria-pressed={repeat !== 'off'}
        aria-label="Repeat"
        title={repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat queue' : 'Repeat one track'}
        className={cn('grid h-9 w-9 place-items-center rounded-full transition hover:bg-raised', repeat !== 'off' ? 'text-mint' : 'text-fog')}
      >
        {repeat === 'one' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
      </button>
    </div>
  );
}

function Volume() {
  const volume = usePlayer((state) => state.volume);
  const setVolume = usePlayer((state) => state.setVolume);
  const muted = volume === 0;

  return (
    <div className="hidden items-center gap-2 lg:flex">
      <button
        type="button"
        onClick={() => setVolume(muted ? 0.7 : 0)}
        aria-label={muted ? 'Unmute' : 'Mute'}
        className="grid h-8 w-8 place-items-center rounded-full text-fog transition hover:text-chalk"
      >
        {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(event) => setVolume(Number(event.target.value))}
        aria-label="Volume"
        className="h-1 w-24"
        style={{
          background: `linear-gradient(to right, #5eead4 ${volume * 100}%, #262632 ${volume * 100}%)`,
        }}
      />
    </div>
  );
}

export function Player() {
  const current = usePlayer((state) => state.current);
  const playing = usePlayer((state) => state.playing);
  const context = usePlayer((state) => state.context);
  const toggle = usePlayer((state) => state.toggle);
  const progressMs = usePlayer((state) => state.progressMs);
  const durationMs = usePlayer((state) => state.durationMs);
  const error = usePlayer((state) => state.error);
  const dismissError = usePlayer((state) => state.dismissError);
  const [expanded, setExpanded] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  // Android hardware back: close the player or the queue before leaving the page.
  useEffect(() => {
    const onBack = (event: Event) => {
      if (queueOpen) {
        setQueueOpen(false);
        event.preventDefault();
        return;
      }
      if (expanded) {
        setExpanded(false);
        event.preventDefault();
      }
    };
    window.addEventListener('anniefy:back', onBack);
    return () => window.removeEventListener('anniefy:back', onBack);
  }, [expanded, queueOpen]);

  return (
    <>
      {error ? (
        <div className="fixed inset-x-0 bottom-[calc(136px+env(safe-area-inset-bottom))] z-[60] px-3 lg:bottom-[calc(104px+env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-pink/30 bg-[#1b1016] px-4 py-2.5 text-sm text-pink shadow-xl">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={dismissError} aria-label="Dismiss" className="text-pink/70 hover:text-pink">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Mobile mini player, sits above the bottom navigation */}
      {current ? (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 lg:hidden">
          <div className="border-t border-line bg-ink-2/95 backdrop-blur">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-line">
              <div
                className="h-full bg-gradient-to-r from-violet to-mint transition-[width]"
                style={{
                  width: `${Math.min(
                    100,
                    ((progressMs || 0) / Math.max(1, durationMs || current.durationMs || 1)) * 100,
                  )}%`,
                }}
              />
            </div>
            <div className="flex items-center gap-3 px-3 py-2">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
                aria-label="Open the player"
              >
                <Cover src={current.art} alt={current.title} className="h-10 w-10" rounded="rounded-lg" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{current.title}</span>
                  <span className="block truncate text-xs text-fog">{current.artist}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? 'Pause' : 'Play'}
                className="grid h-9 w-9 place-items-center rounded-full bg-chalk text-ink"
              >
                {playing ? <Pause className="h-4 w-4 fill-ink" /> : <Play className="h-4 w-4 translate-x-[1px] fill-ink" />}
              </button>
              <button
                type="button"
                onClick={() => { usePlayer.getState().next(); }}
                aria-label="Next"
                className="grid h-9 w-9 place-items-center rounded-full text-chalk"
              >
                <SkipForward className="h-4 w-4 fill-chalk" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Desktop player */}
      <div className="fixed inset-x-0 bottom-0 z-40 hidden border-t border-line bg-ink-2/95 backdrop-blur lg:block">
        <div className="mx-auto grid max-w-[1700px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-6 px-5 py-3">
          <div className="flex min-w-0 items-center gap-3">
            {current ? (
              <>
                <Cover src={current.art} alt={current.title} className="h-12 w-12" rounded="rounded-lg" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{current.title}</p>
                  <p className="truncate text-xs text-fog">{current.artist}</p>
                </div>
                <LikeButton track={current} />
              </>
            ) : (
              <p className="text-sm text-fog">Pick a track to start listening.</p>
            )}
          </div>

          <div className="w-[min(42vw,520px)]">
            <Controls />
            <div className="mt-1">
              <ProgressBar />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {context ? <p className="hidden max-w-[160px] truncate text-xs text-fog xl:block">From {context}</p> : null}
            <Link
              to="/jam"
              aria-label="Start or join a jam"
              title="Jam — listen together"
              className="grid h-9 w-9 place-items-center rounded-full text-fog transition hover:text-mint"
            >
              <QrCode className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => setQueueOpen(true)}
              aria-label="Open the queue"
              className="grid h-9 w-9 place-items-center rounded-full text-fog transition hover:text-chalk"
            >
              <ListMusic className="h-4 w-4" />
            </button>
            <Volume />
          </div>
        </div>
      </div>

      {/* Full-screen mobile player */}
      {expanded && current ? (
        <div className="fixed inset-0 z-[80] flex flex-col overflow-y-auto overscroll-contain bg-gradient-to-b from-[#171325] via-ink-2 to-ink px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] lg:hidden">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse player"
              className="grid h-9 w-9 place-items-center rounded-full text-chalk"
            >
              <ChevronDown className="h-6 w-6" />
            </button>
            <p className="text-[11px] uppercase tracking-wider text-fog">{context ?? 'Now playing'}</p>
            <span className="w-9" />
          </div>

          <div className="mt-6 flex-1">
            <Cover
              src={current.art}
              alt={current.title}
              className="mx-auto aspect-square w-full max-w-[min(100%,44dvh)] shadow-2xl shadow-black/60"
              rounded="rounded-3xl"
            />
            <div className="mt-6 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-display text-2xl font-semibold">{current.title}</p>
                <Link
                  to={current.artistId ? `/artist/${toPathId(current.artistId)}` : '/search'}
                  className="mt-1 block truncate text-sm text-fog hover:text-chalk"
                >
                  {current.artist}
                </Link>
              </div>
              <LikeButton track={current} />
            </div>
            <div className="mt-5">
              <ProgressBar />
            </div>
            <div className="mt-4">
              <Controls large />
            </div>
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setQueueOpen(true)}
                className="flex items-center gap-2 text-xs text-fog"
              >
                <ListMusic className="h-4 w-4" /> Queue
              </button>
              {current.permalink || current.externalUrl ? (
                <a
                  href={(current.permalink ?? current.externalUrl) as string}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 text-xs text-fog"
                >
                  <ExternalLink className="h-4 w-4" /> Source
                </a>
              ) : null}
            </div>
            <p className="mt-4 text-[11px] leading-relaxed text-fog/70">{current.license ?? 'Artist-uploaded'}</p>
          </div>
        </div>
      ) : null}

      {queueOpen ? (
        <div
          className="fixed inset-0 z-[85] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Queue"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setQueueOpen(false);
          }}
        >
          <div className="animate-rise max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl border border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl sm:pb-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Queue</h2>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                aria-label="Close queue"
                className="grid h-8 w-8 place-items-center rounded-full text-fog hover:text-chalk"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <QueueList compact />
          </div>
        </div>
      ) : null}
    </>
  );
}
