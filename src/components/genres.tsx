import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { GENRES } from '../lib/catalog';
import { cn } from '../lib/cn';

export function GenreTile({ value, label, tint, blurb }: { value: string; label: string; tint: string; blurb: string }) {
  return (
    <Link
      to={`/discover?genre=${encodeURIComponent(value)}`}
      className={cn(
        'group relative flex h-28 flex-col justify-between overflow-hidden rounded-2xl border border-line/70 bg-gradient-to-br p-3.5 transition hover:-translate-y-0.5 hover:border-violet/40 sm:h-32',
        tint,
      )}
    >
      <div className="absolute -right-4 -top-4 h-20 w-20 rounded-full bg-white/5 blur-xl transition group-hover:bg-white/10" />
      <p className="font-display text-base font-semibold leading-tight text-chalk">{label}</p>
      <div className="flex items-end justify-between gap-2">
        <p className="text-[11px] leading-snug text-chalk/70">{blurb}</p>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-chalk/60 transition group-hover:text-chalk" />
      </div>
    </Link>
  );
}

export function GenreGrid() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {GENRES.map((genre) => (
        <GenreTile key={genre.value} {...genre} />
      ))}
    </div>
  );
}

export function GenreStrip() {
  return (
    <div className="scrollbar-none -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1">
      {GENRES.map((genre) => (
        <Link
          key={genre.value}
          to={`/discover?genre=${encodeURIComponent(genre.value)}`}
          className={cn(
            'relative h-16 w-36 shrink-0 snap-start overflow-hidden rounded-xl border border-line/60 bg-gradient-to-br px-3 py-2 text-sm font-medium transition hover:-translate-y-0.5',
            genre.tint,
          )}
        >
          <span className="relative">{genre.label}</span>
        </Link>
      ))}
    </div>
  );
}
