import { ExternalLink, Play, X } from 'lucide-react';
import { useEmbed } from '../store/embed';
import { releasePlayerFor } from '../lib/fullPlayer';
import type { Playlist } from '../types';
import { Cover } from './ui';
import { YouTubeDockPlayer } from './youtubePlayer';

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
  const release = useEmbed((state) => state.release);
  const closeRelease = useEmbed((state) => state.closeRelease);

  // A whole release with no audio here still plays in the app: the platform's
  // playlist player, in order, inside the same dock.
  if (release) {
    return (
      <div className="fixed inset-x-0 bottom-[calc(136px+env(safe-area-inset-bottom))] z-[55] px-3 lg:bottom-[calc(104px+env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-2xl shadow-black/50 backdrop-blur">
          <div className="flex items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{release.name}</p>
              <p className="truncate text-[11px] text-fog">
                {release.count > 0
                  ? `${release.count} songs, every one in full — played by ${release.provider}`
                  : `Played by ${release.provider}`}
              </p>
            </div>
            {release.openUrl ? (
              <a
                href={release.openUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open in ${release.provider}`}
                title={
                  release.provider === 'YouTube'
                    ? 'Play this list in the YouTube app — it keeps playing with the screen locked'
                    : `Open in ${release.provider}`
                }
                className={
                  release.provider === 'YouTube'
                    ? 'shrink-0 rounded-full border border-mint/40 px-3 py-1.5 text-[11px] font-medium text-mint transition hover:border-mint hover:text-chalk'
                    : 'grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk'
                }
              >
                {release.provider === 'YouTube' ? (
                  <span className="flex items-center gap-1.5">
                    <ExternalLink className="h-3.5 w-3.5" /> YouTube app
                  </span>
                ) : (
                  <ExternalLink className="h-3.5 w-3.5" />
                )}
              </a>
            ) : null}
            <button
              type="button"
              onClick={closeRelease}
              aria-label="Close the release player"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {release.provider === 'YouTube' ? (
            <YouTubeDockPlayer
              url={release.url}
              height={release.height}
              mode="playlist"
              openUrl={release.openUrl}
            />
          ) : (
            <iframe
              key={release.url}
              title={`${release.provider} — ${release.name}`}
              src={release.url}
              height={release.height}
              width="100%"
              loading="lazy"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              className="block w-full border-0"
            />
          )}
        </div>
      </div>
    );
  }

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
              title={
                provider === 'YouTube'
                  ? 'Play this song in the YouTube app — it keeps playing with the screen locked'
                  : `Open in ${provider}`
              }
              className={
                provider === 'YouTube'
                  ? 'shrink-0 rounded-full border border-mint/40 px-3 py-1.5 text-[11px] font-medium text-mint transition hover:border-mint hover:text-chalk'
                  : 'grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk'
              }
            >
              {provider === 'YouTube' ? (
                <span className="flex items-center gap-1.5">
                  <ExternalLink className="h-3.5 w-3.5" /> YouTube app
                </span>
              ) : (
                <ExternalLink className="h-3.5 w-3.5" />
              )}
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
        {track.source === 'youtube' || track.source === 'ytmusic' ? (
          <p className="border-t border-line/60 px-3 py-2 text-[11px] leading-relaxed text-fog">
            The whole song, played by YouTube. Ads on it pay the rights holder — Anniefy never touches the audio.
            Locking the phone stops this player; <b>YouTube app</b> opens the same video in YouTube’s own
            player, which keeps going with the screen off.
          </p>
        ) : null}
        {provider === 'YouTube' ? (
          <YouTubeDockPlayer url={url} height={height} mode="track" openUrl={openUrl} />
        ) : (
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
        )}
      </div>
    </div>
  );
}

/**
 * The whole imported release in the platform's player, so every song is
 * playable in full — including the ones Anniefy has no licence to stream.
 *
 * It never plays by itself: mounting the frame starts its own audio, so it is
 * only mounted when the listener asks for it, and it is unmounted the moment
 * Anniefy's own player starts. One song sounds at a time, like a single player.
 */
export function PlaylistEmbed({ playlist }: { playlist: Playlist }) {
  const target = releasePlayerFor(playlist);
  const release = useEmbed((state) => state.release);
  const showRelease = useEmbed((state) => state.showRelease);
  const closeRelease = useEmbed((state) => state.closeRelease);
  if (!target) return null;

  const open = release?.id === playlist.id;
  const count = playlist.tracks.length;

  return (
    <section id="playlist-player" className="scroll-mt-20 rounded-2xl border border-line bg-surface/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-3">
        <div>
          <p className="text-sm font-medium">{count > 0 ? `Play all ${count} songs` : 'Play this release'}</p>
          <p className="text-[11px] leading-relaxed text-fog">
            {target.provider === 'Deezer'
              ? 'Deezer plays 30 seconds to signed-out listeners; sign in inside this player for whole songs. Songs that exist as an open upload play in full here instead.'
              : target.provider === 'YouTube'
                ? 'Every song in this playlist plays in full, in order, in YouTube’s official player. Ads there pay the rights holders.'
                : `Full songs, streamed by ${target.provider} inside Anniefy — no new tab.`}{' '}
            Only one player sounds at a time, so starting this one pauses Anniefy’s own player.
          </p>
          {target.provider === 'YouTube' && target.openUrl ? (
            <a
              href={target.openUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-start gap-1.5 text-[11px] font-medium leading-relaxed text-mint transition hover:text-chalk"
            >
              <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
              Lock the phone? Play the whole list in the YouTube app — it keeps going with the screen off.
            </a>
          ) : null}
        </div>
        {open ? (
          <button
            type="button"
            onClick={closeRelease}
            className="rounded-full border border-line px-4 py-1.5 text-xs text-fog transition hover:text-chalk"
          >
            Hide player
          </button>
        ) : null}
      </div>
      {open ? (
        <p className="rounded-xl border border-dashed border-mint/40 bg-mint/5 px-4 py-6 text-center text-xs text-mint">
          Playing in the dock at the bottom of the screen — every song, in order.
        </p>
      ) : (
        <button
          type="button"
          onClick={() => showRelease(playlist)}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-ink/40 px-4 py-8 text-sm font-medium text-chalk transition hover:border-violet/40 hover:bg-raised"
        >
          <Play className="h-4 w-4 fill-chalk" />
          {count > 0 ? `Play all ${count} in ${target.provider}` : `Play this release in ${target.provider}`}
        </button>
      )}
    </section>
  );
}
