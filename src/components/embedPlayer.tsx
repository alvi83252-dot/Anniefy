import { useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useEmbed } from '../store/embed';
import { releasePlayerFor } from '../lib/fullPlayer';
import type { Playlist } from '../types';
import { Cover } from './ui';

/**
 * A recording Anniefy is not licensed to stream plays inside the platform that
 * owns it. The dock keeps that player next to the app's own, so pressing play
 * on any song in the catalogue plays the whole song without leaving the page.
 */
export function EmbedDock() {
  const track = useEmbed((state) => state.track);
  const url = useEmbed((state) => state.url);
  const provider = useEmbed((state) => state.provider);
  const openUrl = useEmbed((state) => state.openUrl);
  const height = useEmbed((state) => state.height);
  const close = useEmbed((state) => state.close);

  if (!track || !url || !provider) return null;

  return (
    <div className="fixed inset-x-0 bottom-[calc(136px+env(safe-area-inset-bottom))] z-[55] px-3 lg:bottom-[calc(104px+env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-2xl shadow-black/50 backdrop-blur">
        <div className="flex items-center gap-2 px-3 py-2">
          <Cover src={track.art} alt={track.title} className="h-8 w-8" rounded="rounded-md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{track.title}</p>
            <p className="truncate text-[11px] text-fog">
              {track.artist} · {provider} player
            </p>
          </div>
          {openUrl ? (
            <a
              href={openUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open in ${provider}`}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
          <button
            type="button"
            onClick={close}
            aria-label={`Close ${provider} player`}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {track.source === 'deezer' ? (
          <p className="border-t border-line/60 px-3 py-2 text-[11px] leading-relaxed text-fog">
            Deezer gives signed-out listeners 30 seconds. Sign in to Deezer inside this player to hear the whole song.
          </p>
        ) : null}
        {track.source === 'youtube' ? (
          <p className="border-t border-line/60 px-3 py-2 text-[11px] leading-relaxed text-fog">
            The whole song, played by YouTube. Ads on it pay the rights holder — Anniefy never touches the audio.
          </p>
        ) : null}
        <iframe
          key={url}
          title={`${provider} player — ${track.title}`}
          src={url}
          height={height}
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
 * The whole imported release in the platform's player, so every song is
 * playable in full — including the ones Anniefy has no licence to stream.
 */
export function PlaylistEmbed({ playlist }: { playlist: Playlist }) {
  const target = releasePlayerFor(playlist);
  const [open, setOpen] = useState(true);
  // Two platform players would play over each other, so this one steps aside
  // whenever the floating dock has a track.
  const docked = useEmbed((state) => state.track !== null);
  const dockedProvider = useEmbed((state) => state.provider);
  if (!target) return null;

  return (
    <section id="playlist-player" className="scroll-mt-20 rounded-2xl border border-line bg-surface/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-3">
        <div>
          <p className="text-sm font-medium">
            {playlist.tracks.length > 0 ? `Play all ${playlist.tracks.length} songs` : 'Play this release'}
          </p>
          <p className="text-[11px] leading-relaxed text-fog">
            {target.provider === 'Deezer'
              ? 'Deezer plays 30 seconds to signed-out listeners; sign in inside this player for whole songs. Songs that exist as an open upload play in full here instead.'
              : target.provider === 'YouTube'
                ? 'Every song in this playlist plays in full, in order, in YouTube’s official player. Ads there pay the rights holders.'
                : `Full songs, streamed by ${target.provider} inside Anniefy — no new tab.`}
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
          {dockedProvider ?? 'The platform'} is playing a single song in the mini player — close it to go back to the
          whole release.
        </p>
      ) : open ? (
        <iframe
          key={target.url}
          title={`${target.provider} — ${playlist.name}`}
          src={target.url}
          width="100%"
          height={target.height}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          className="block w-full rounded-xl border-0"
        />
      ) : null}
    </section>
  );
}
