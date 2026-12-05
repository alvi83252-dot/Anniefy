import { useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useEmbed } from '../store/embed';
import { spotifyPlaylistEmbedUrl } from '../lib/spotifyEmbed';
import type { Playlist } from '../types';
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

/**
 * The whole imported playlist in Spotify's official player, so every song is
 * playable in full — including the ones with no independent upload to stream.
 */
export function SpotifyPlaylistEmbed({ playlist }: { playlist: Playlist }) {
  const url = spotifyPlaylistEmbedUrl(playlist);
  const [open, setOpen] = useState(true);
  // Two Spotify players would play over each other, so this one steps aside
  // whenever the floating dock has a track.
  const docked = useEmbed((state) => state.track !== null);
  if (!url) return null;

  return (
    <section id="playlist-player" className="scroll-mt-20 rounded-2xl border border-line bg-surface/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-3">
        <div>
          <p className="text-sm font-medium">
            {playlist.tracks.length > 0 ? `Play all ${playlist.tracks.length} songs` : 'Play this playlist'}
          </p>
          <p className="text-[11px] leading-relaxed text-fog">
            Full songs, streamed by Spotify inside Anniefy — no sign-in, no new tab.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="rounded-full border border-line px-4 py-1.5 text-xs text-fog transition hover:text-chalk"
        >
          {open ? 'Hide player' : 'Show player'}
        </button>
      </div>
      {docked ? (
        <p className="rounded-xl border border-line bg-ink/40 px-3 py-4 text-xs text-fog">
          Spotify is playing a single song in the mini player — close it to go back to the whole playlist.
        </p>
      ) : open ? (
        <iframe
          key={url}
          title={`Spotify playlist — ${playlist.name}`}
          src={url}
          width="100%"
          height={380}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          className="block w-full rounded-xl border-0"
        />
      ) : null}
    </section>
  );
}
