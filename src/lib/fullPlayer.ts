import type { Playlist, Track } from '../types';
import { spotifyEmbedUrl, spotifyPlaylistEmbedUrl } from './spotifyEmbed';
import { youtubeVideoId } from './youtube';

export type FullPlayerProvider = 'Deezer' | 'Spotify' | 'YouTube';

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
 * licence, which is also what gives the listener the whole track rather than a
 * clip — Deezer for its catalogue, Spotify for imports, YouTube for its own
 * uploads. Every player is the platform's official embed; no audio is extracted.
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

  const spotify = spotifyEmbedUrl(track);
  if (spotify) {
    return {
      provider: 'Spotify',
      url: spotify,
      openUrl: track.externalUrl ?? track.permalink ?? 'https://open.spotify.com',
      height: 152,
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

  const url = spotifyPlaylistEmbedUrl(playlist);
  if (url) {
    return {
      provider: 'Spotify',
      url,
      openUrl: playlist.externalUrl ?? 'https://open.spotify.com',
      height: 380,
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

  return null;
}
