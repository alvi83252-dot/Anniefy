import type { Track } from '../types';

const NAMES: Record<string, string> = {
  audius: 'Audius',
  audiometa: 'Audiometa',
  archive: 'Internet Archive',
  commons: 'Wikimedia Commons',
  jamendo: 'Jamendo',
  ccmixter: 'ccMixter',
  deezer: 'Deezer',
  spotify: 'Spotify',
  youtube: 'YouTube',
  ytmusic: 'YouTube Music',
  local: 'Source',
};

/** Human name for the platform a track came from. */
export function sourceLabel(track: Track): string {
  return NAMES[track.source] ?? 'Source';
}

/** True when only an excerpt is authorised, never the whole recording. */
export function isPreview(track: Track): boolean {
  return track.streamKind === 'preview';
}

/**
 * The badge a row needs, if any: a preview is called a preview, and a song that
 * lives in another platform's player names that platform. Full streams get no
 * badge — there is nothing to warn about.
 */
export function playbackLabel(track: Track): string | null {
  if (track.streamKind === 'preview') return 'Preview';
  if (!track.playable) return sourceLabel(track);
  return null;
}
