import { ExternalLink, X } from 'lucide-react';
import { useEmbed } from '../store/embed';
import { Cover } from './ui';

/**
 * Tracks imported from Spotify that have no independent upload play here
 * through Spotify's official embed, so nothing in the playlist is locked.
 */
export function SpotifyEmbedDock() {
  const track = useEmbed((state) => state.track);
  const url = useEmbed((state) => state.url);
  const close = useEmbed((state) => state.close);

  if (!track || !url) return null;

  return (
    <div className="fixed inset-x-0 bottom-[calc(136px+env(safe-area-inset-bottom))] z-[55] px-3 lg:bottom-[calc(104px+env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-2xl shadow-black/50 backdrop-blur">
        <div className="flex items-center gap-2 px-3 py-2">
          <Cover src={track.art} alt={track.title} className="h-8 w-8" rounded="rounded-md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{track.title}</p>
            <p className="truncate text-[11px] text-fog">{track.artist} · Spotify player</p>
          </div>
          <a
            href={track.externalUrl ?? 'https://open.spotify.com'}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in Spotify"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={close}
            aria-label="Close Spotify player"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <iframe
          key={url}
          title={`Spotify player — ${track.title}`}
          src={url}
          height={152}
          width="100%"
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          className="block w-full border-0"
        />
      </div>
    </div>
  );
}
