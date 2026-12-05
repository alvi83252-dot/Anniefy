import type { Track } from '../types';

/**
 * Cross-catalogue ranking and duplicate handling.
 *
 * Several providers can return the same recording. Two things decide which copy
 * survives: whether Anniefy may stream it in full, and how well it matches what
 * was asked for. A full stream always wins a duplicate, so a preview or a
 * platform-only entry can never shadow the song Anniefy can actually play.
 */

export function normalise(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function tokens(value: string): string[] {
  return normalise(value).split(' ').filter(Boolean);
}

/**
 * The same recording often arrives with a credit tag attached. Only those tags
 * are dropped: a remix or live version is a different recording and must keep
 * its own entry.
 */
function trackKey(track: Track): string {
  return normalise(
    `${track.title} ${track.artist}`.replace(
      /[([][^)\]]*\b(feat|ft|featuring|with|prod|remaster(ed)?)\b[^)\]]*[)\]]/gi,
      ' ',
    ),
  );
}

/** Words that mark an upload as a version of a song, not the song itself. */
const VERSION_WORDS = [
  'remix',
  'remixed',
  'rmx',
  'rework',
  'bootleg',
  'mashup',
  'edit',
  'flip',
  'slowed',
  'reverb',
  'nightcore',
  'sped',
  'extended',
  'instrumental',
  'karaoke',
  'cover',
  'tribute',
  'version',
  'live',
  'session',
  'demo',
  'stripped',
  'acoustic',
  'piano',
  '8d',
  'remake',
];

/** True for reworks, covers and other uploads that are not the recording asked for. */
export function isVersionUpload(track: Track): boolean {
  return tokens(`${track.title} ${track.album ?? ''}`).some((word) => VERSION_WORDS.includes(word));
}

/**
 * 3 = Anniefy streams the whole recording, 2 = a recognised preview clip,
 * 1 = the song only exists in another platform's player.
 */
export function playbackRank(track: Track): number {
  if (track.playable && track.audioUrl) return track.streamKind === 'preview' ? 2 : 3;
  return track.streamKind === 'preview' ? 2 : 1;
}

/**
 * A listener who asks for a song wants that song, so an upload tagged as a
 * remix, cover, live take or sped-up edit sits below the original recording —
 * unless they asked for that version by name.
 */
function versionPenalty(track: Track, needle: string): number {
  const asked = tokens(needle);
  let penalty = 0;
  for (const word of tokens(`${track.title} ${track.album ?? ''}`)) {
    if (!VERSION_WORDS.includes(word) || asked.includes(word)) continue;
    penalty -= 2.4;
    if (penalty <= -4.8) break;
  }
  return penalty;
}

/**
 * Results are re-scored on how well the title and artist match the query, how
 * popular the recording is, whether it is the recording at all, and whether
 * Anniefy can stream the whole thing.
 */
export function relevance(track: Track, needle: string): number {
  const title = normalise(track.title);
  const artist = normalise(track.artist);
  let score = 0;
  if (title === needle) score += 6;
  else if (title.startsWith(needle)) score += 4;
  else if (title.includes(needle)) score += 2;
  if (artist === needle) score += 5;
  else if (artist.includes(needle)) score += 3;
  const words = needle.split(' ').filter(Boolean);
  if (words.length > 0) {
    const hay = `${title} ${artist}`;
    score += (words.filter((word) => hay.includes(word)).length / words.length) * 2;
  }
  const streamBonus = track.playable && track.streamKind !== 'preview' ? 1.5 : 0;
  return score + (track.popularity ?? 0) * 3 + streamBonus + versionPenalty(track, needle);
}

/**
 * Merges any number of provider result sets into one list: one entry per
 * recording, the best-playable copy kept, ranked when a query is supplied.
 */
export function mergeAll(groups: readonly (readonly Track[])[], query = ''): Track[] {
  const seen = new Map<string, number>();
  const merged: Track[] = [];

  for (const group of groups) {
    for (const track of group) {
      const key = trackKey(track);
      const at = seen.get(key);
      if (at === undefined) {
        seen.set(key, merged.length);
        merged.push(track);
        continue;
      }
      // Keep the copy Anniefy can play in full, not whichever arrived first.
      if (playbackRank(track) > playbackRank(merged[at])) merged[at] = track;
    }
  }

  const needle = normalise(query);
  if (!needle) return merged;
  return merged
    .map((track, index) => ({ track, index, score: relevance(track, needle) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.track);
}

export function mergeTracks(primary: readonly Track[], secondary: readonly Track[], query = ''): Track[] {
  return mergeAll([primary, secondary], query);
}
