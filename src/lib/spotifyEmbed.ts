import type { Track } from '../types';

/**
 * Spotify's embeddable track id. Imported tracks keep their Spotify page and
 * source id, so an unmatched track can still play through Spotify's own player
 * instead of being sent to another tab.
 */
export function spotifyTrackId(track: Track): string | null {
  const link = track.externalUrl ?? track.permalink;
  const fromLink = link?.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/);
  if (fromLink) return fromLink[1];
  if (track.source === 'spotify' && /^[A-Za-z0-9]{22}$/.test(track.sourceId)) return track.sourceId;
  return null;
}

/** Official Spotify embed player for a track; Spotify serves the audio. */
export function spotifyEmbedUrl(track: Track): string | null {
  const id = spotifyTrackId(track);
  if (!id) return null;
  return `https://open.spotify.com/embed/track/${id}?utm_source=generator&theme=0`;
}
