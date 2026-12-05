import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { SEED } from '../lib/catalog';
import { toPathId } from '../lib/ids';
import { relatedTracks } from '../lib/recommend';
import type { Track } from '../types';
import { usePlayer } from '../store/player';
import { Cover } from './ui';
import { QueueList } from './player';

export function RightRail() {
  const current = usePlayer((state) => state.current);
  const related = useMemo(() => (current ? relatedTracks(current, SEED.tracks, 5) : []), [current]);

  return (
    <aside className="scrollbar-none fixed right-0 top-0 hidden h-[calc(100dvh-96px)] w-[340px] flex-col gap-6 overflow-y-auto border-l border-line/60 bg-ink-2/40 px-5 pb-6 pt-6 xl:flex">
      {current ? (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-fog">Now playing</h2>
            {current.permalink || current.externalUrl ? (
              <a
                href={(current.permalink ?? current.externalUrl) as string}
                target="_blank"
                rel="noreferrer"
                aria-label="Open source"
                className="text-fog transition hover:text-chalk"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            ) : null}
          </div>
          <Cover src={current.art} alt={current.title} className="aspect-square w-full" rounded="rounded-2xl" />
          <p className="mt-3 truncate font-display text-lg font-semibold">{current.title}</p>
          <Link
            to={current.artistId ? `/artist/${toPathId(current.artistId)}` : '/search'}
            className="truncate text-sm text-fog hover:text-chalk"
          >
            {current.artist}
          </Link>
          <p className="mt-2 text-[11px] leading-relaxed text-fog/80">{current.license ?? 'Artist-uploaded'}</p>
        </section>
      ) : (
        <section className="card-grad rounded-2xl border border-line p-4">
          <h2 className="font-display text-lg font-semibold">Nothing playing yet</h2>
          <p className="mt-1 text-sm text-fog">
            Start with a genre or the curated shelves — everything streams free.
          </p>
          <Link
            to="/discover"
            className="mt-3 inline-flex rounded-full bg-chalk px-4 py-2 text-xs font-semibold text-ink"
          >
            Browse music
          </Link>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-surface/70 p-3">
        <QueueList compact />
      </section>

      {related.length > 0 ? (
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-fog">Because you played this</h2>
          <div className="space-y-1">
            {related.map((track) => (
              <RelatedRow key={track.id} track={track} />
            ))}
          </div>
        </section>
      ) : null}

      <p className="mt-auto text-[11px] leading-relaxed text-fog/60">
        Music on Anniefy is artist-uploaded and independently licensed. Rights stay with the artists.
      </p>
    </aside>
  );
}

function RelatedRow({ track }: { track: Track }) {
  const playQueue = usePlayer((state) => state.playQueue);

  return (
    <button
      type="button"
      onClick={() => playQueue([track], 0, 'Related tracks')}
      className="flex w-full items-center gap-2 rounded-xl p-1.5 text-left transition hover:bg-raised"
    >
      <Cover src={track.art} alt={track.title} className="h-9 w-9" rounded="rounded-lg" />
      <span className="min-w-0">
        <span className="block truncate text-xs font-medium">{track.title}</span>
        <span className="block truncate text-[11px] text-fog">{track.artist}</span>
      </span>
    </button>
  );
}
