import type { Playlist, Track } from '../types';
import { youtubeVideoId } from './youtube';

export type FullPlayerProvider = 'Deezer' | 'YouTube';

export interface FullPlayerTarget {
  provider: FullPlayerProvider;
  /** Official player URL, served by the platform that owns the recording. */
  url: string;
  /** The song or release on that platform, for listeners using its app. */
  openUrl: string | null;
  /** Frame height that fits the platform's player without clipping it. */
  height: number;
}

function deezerId(track: Track): string | null {
  if (track.source !== 'deezer') return null;
  return /^\d+$/.test(track.sourceId) ? track.sourceId : null;
}

/**
 * Major-label audio cannot be streamed by Anniefy itself: no licence comes with
 * a public catalogue. Those songs play through the platform that does hold the
 * licence — Deezer for its catalogue, YouTube for its own uploads — full length,
 * in that platform's official player, one song at a time.
 *
 * Spotify's embed is deliberately not one of them: it plays a 30-second preview
 * to a signed-out listener and then stops, so it is never embedded. Spotify's
 * own player is only used when the listener opts in (Settings → Spotify player),
 * which is the Web Playback SDK streaming to their own Premium account — see
 * `lib/spotifyPlayer.ts` and `store/embed.ts`. Otherwise an import's songs are
 * matched to open uploads of the same recording and played by Anniefy itself
 * (see `store/fullStream.ts`).
 */
export function fullPlayerFor(track: Track): FullPlayerTarget | null {
  const video = youtubeVideoId(track);
  if (video && deezerId(track) === null) {
    return {
      provider: 'YouTube',
      // The rights holder's upload, played by YouTube — full length, ads and all.
      url: `https://www.youtube-nocookie.com/embed/${video}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
      openUrl: track.externalUrl ?? track.permalink ?? `https://www.youtube.com/watch?v=${video}`,
      height: 232,
    };
  }

  const id = deezerId(track);
  if (id) {
    return {
      provider: 'Deezer',
      url: `https://widget.deezer.com/widget/dark/track/${id}?autoplay=true`,
      openUrl: track.permalink ?? track.externalUrl ?? `https://www.deezer.com/track/${id}`,
      height: 180,
    };
  }

  return null;
}

/** The whole album/playlist in the same player, so "play all" also plays in full. */
export function releasePlayerFor(playlist: Playlist): FullPlayerTarget | null {
  if (playlist.id.startsWith('youtube:')) {
    const id = playlist.id.slice('youtube:'.length);
    if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) return null;
    return {
      provider: 'YouTube',
      // `videoseries` plays the playlist in order, every song in full.
      url: `https://www.youtube-nocookie.com/embed/videoseries?list=${id}&rel=0&playsinline=1`,
      openUrl: playlist.externalUrl ?? `https://www.youtube.com/playlist?list=${id}`,
      height: 420,
    };
  }

  if (playlist.id.startsWith('deezer:')) {
    const id = playlist.id.slice('deezer:'.length);
    if (!/^\d+$/.test(id)) return null;
    return {
      provider: 'Deezer',
      url: `https://widget.deezer.com/widget/dark/album/${id}`,
      openUrl: playlist.externalUrl ?? `https://www.deezer.com/album/${id}`,
      height: 380,
    };
  }

  // A Spotify playlist has no player here at all: it is played by Anniefy.
  return null;
}
