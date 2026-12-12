import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Heart, Music4, Pause, Play, X } from 'lucide-react';
import { cn } from '../lib/cn';
import type { Track } from '../types';
import { useApp } from '../store/app';

export function Cover({
  src,
  alt,
  className,
  rounded = 'rounded-xl',
}: {
  src?: string | null;
  alt: string;
  className?: string;
  rounded?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  return (
    <div className={cn('relative shrink-0 overflow-hidden bg-raised', rounded, className)}>
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="grid h-full w-full place-items-center bg-gradient-to-br from-violet/25 via-raised to-mint/15">
          <Music4 className="h-1/3 w-1/3 text-fog/50" />
        </div>
      )}
    </div>
  );
}

export function PlayButton({
  onClick,
  playing = false,
  size = 'md',
  className,
  label = 'Play',
}: {
  onClick: () => void;
  playing?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  label?: string;
}) {
  const dims = size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-9 w-9' : 'h-11 w-11';
  const icon = size === 'lg' ? 'h-6 w-6' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        'grid place-items-center rounded-full bg-gradient-to-br from-violet via-pink to-mint text-ink shadow-lg shadow-violet/25 transition hover:scale-105 active:scale-95',
        dims,
        className,
      )}
    >
      {playing ? <Pause className={cn(icon, 'fill-ink')} /> : <Play className={cn(icon, 'translate-x-[1px] fill-ink')} />}
    </button>
  );
}

export function LikeButton({ track, className }: { track: Track; className?: string }) {
  const liked = useApp((state) => state.lib.liked.some((entry) => entry.id === track.id));
  const toggleLike = useApp((state) => state.toggleLike);
  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
      title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleLike(track);
      }}
      className={cn(
        'grid h-9 w-9 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk',
        liked && 'text-pink',
        className,
      )}
    >
      <Heart className={cn('h-4 w-4 transition', liked && 'scale-110 fill-pink')} />
    </button>
  );
}

export function EqBars({ className }: { className?: string }) {
  return (
    <span className={cn('flex h-4 items-end gap-[2px]', className)} aria-hidden>
      {[0, 1, 2].map((bar) => (
        <span
          key={bar}
          className="w-[3px] rounded-sm bg-mint animate-eq"
          style={{ height: '100%', animationDelay: `${bar * 0.15}s` }}
        />
      ))}
    </span>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-chalk sm:text-2xl">{title}</h2>
        {subtitle ? <p className="mt-1 text-sm text-fog">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Badge({
  children,
  tone = 'muted',
}: {
  children: ReactNode;
  tone?: 'muted' | 'mint' | 'violet' | 'pink';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        tone === 'mint' && 'border-mint/30 bg-mint/10 text-mint',
        tone === 'violet' && 'border-violet/30 bg-violet/10 text-violet',
        tone === 'pink' && 'border-pink/30 bg-pink/10 text-pink',
        tone === 'muted' && 'border-line bg-raised text-fog',
      )}
    >
      {children}
    </span>
  );
}

export function Empty({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-raised text-violet">
        <Music4 className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mx-auto mt-2 max-w-sm text-sm text-fog">{message}</p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-raised', className)} />;
}

export function ShelfSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="flex gap-4 overflow-hidden">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="w-40 shrink-0 space-y-2 sm:w-44">
          <Skeleton className="aspect-square w-full" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function RowsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-2 py-2">
          <Skeleton className="h-11 w-11" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="animate-rise max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border border-line bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:pb-5">
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-full text-fog transition hover:bg-raised hover:text-chalk"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
