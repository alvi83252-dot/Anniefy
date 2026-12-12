import type { Track } from '../types';
import * as audius from './audius';
import * as archive from './providers/archive';
import * as wikimedia from './providers/wikimedia';
import * as jamendo from './providers/jamendo';
import { bestMatch } from './match';
import { youtubeVideoId } from './youtube';

/**
 * A commercial release that Deezer and Spotify only stream inside their own
 * players often exists here as well: independent artists upload the same
 * recording to Audius, the Internet Archive, Wikimedia Commons and Jamendo.
 *
 * So when the listener presses play on a song Anniefy may not stream, this
 * module looks for that full upload before settling for the platform's
 * 30-second clip. The search is deliberately strict — same title, same artist,
 * a running time within a few seconds and no remix/cover/live variant — so a
 * different recording is never passed off as the song that was asked for.
 */

/** A match is reused for half an hour; the underlying catalogues change slowly. */
const TTL = 30 * 60_000;
/** How long the player waits before it hands the song to the platform instead. */
const DEADLINE_MS = 2500;
const MIN_SCORE = 0.82;
const RESULTS_PER_SOURCE = 8;

/** Mixes, covers and slowed versions are different recordings, not the song. */
const VARIANT =
  /\b(remix|remixed|cover|rework|bootleg|mashup|medley|karaoke|instrumental|acapella|sped up|speed up|slowed|nightcore|8d|live)\b/i;

interface Cached {
  at: number;
  track: Track | null;
}

const cache = new Map<string, Cached>();
const inFlight = new Map<string, Promise<Track | null>>();

/** True for a song that only its own platform can stream today. */
export function needsFullAudio(track: Track): boolean {
  return !track.playable || !track.audioUrl;
}

function variantOnly(candidate: string, original: string): boolean {
  const want = original.match(VARIANT)?.[0]?.toLowerCase() ?? null;
  const have = candidate.match(VARIANT)?.[0]?.toLowerCase() ?? null;
  return have !== null && have !== want;
}

/**
 * A match may only be backed by an upload that is honestly licensed. archive.org
 * hosts many unlicensed copies of commercial releases (an entire major-label
 * album with no licence attached, for instance), and those must never be
 * played in place of the real song.
 */
function licensedUpload(track: Track): boolean {
  const note = track.license ?? '';
  if (!note) return false;
  if (track.source !== 'archive') return true;
  const label = note.replace(/^Internet Archive ·\s*/, '');
  return /^(cc0 public domain|public domain|cc )/i.test(label);
}

function durationAgrees(wantMs: number, haveMs: number): boolean {
  // Unknown lengths are accepted: the title and artist already matched.
  if (!wantMs || !haveMs) return true;
  return Math.abs(wantMs - haveMs) <= Math.max(12_000, wantMs * 0.06);
}

/** The original song, backed by the audio of the matched full upload. */
function upgrade(original: Track, match: Track): Track {
  return {
    ...original,
    audioUrl: match.audioUrl,
    playable: true,
    streamKind: 'full',
    durationMs: match.durationMs || original.durationMs,
    license: match.license ?? match.attribution ?? null,
    attribution: match.attribution ?? original.attribution,
  };
}

async function searchAll(query: string, signal: AbortSignal): Promise<Track[]> {
  const [audiusTracks, archiveResult, commonsResult, jamendoResult] = await Promise.all([
    audius.searchTracks(query, RESULTS_PER_SOURCE).catch(() => [] as Track[]),
    archive.search(query, { limit: RESULTS_PER_SOURCE, signal }).catch(() => null),
    wikimedia.search(query, { limit: RESULTS_PER_SOURCE, signal }).catch(() => null),
    jamendo.search(query, { limit: RESULTS_PER_SOURCE, signal }).catch(() => null),
  ]);
  return [
    ...audiusTracks,
    ...(archiveResult?.tracks ?? []),
    ...(commonsResult?.tracks ?? []),
    ...(jamendoResult?.tracks ?? []),
  ];
}

/** Resolves with the work's value, or with `fallback` once the deadline passes. */
function withDeadline<T>(work: Promise<T>, fallback: T, ms: number, onLate: () => void): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      onLate();
      resolve(fallback);
    }, ms);
    const settle = (value: T) => {
      clearTimeout(timer);
      resolve(value);
    };
    void work.then(settle, () => settle(fallback));
  });
}

async function find(original: Track): Promise<Track | null> {
  // A song already matched to a YouTube upload keeps that upload: its own
  // rights holder plays it in full, with nothing swapped for another recording.
  if (youtubeVideoId(original)) return null;
  const query = `${original.title} ${original.artist.split(',')[0] ?? ''}`.trim();
  if (!query) return null;

  const controller = new AbortController();
  const candidates = await withDeadline(
    searchAll(query, controller.signal),
    [] as Track[],
    DEADLINE_MS,
    () => controller.abort(),
  );

  const eligible = candidates.filter(
    (candidate) =>
      candidate.playable &&
      Boolean(candidate.audioUrl) &&
      candidate.streamKind !== 'preview' &&
      licensedUpload(candidate) &&
      !variantOnly(candidate.title, original.title) &&
      durationAgrees(original.durationMs, candidate.durationMs),
  );

  const best = bestMatch({ title: original.title, artist: original.artist }, eligible, MIN_SCORE);
  return best ? upgrade(original, best.candidate) : null;
}

/**
 * The fullest version of `track` Anniefy can play itself, or null when only the
 * platform that owns it has the recording. Already-playable tracks need nothing
 * and resolve to null immediately.
 */
export function fullAudioFor(track: Track): Promise<Track | null> {
  if (!needsFullAudio(track)) return Promise.resolve(null);

  const hit = cache.get(track.id);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.track);

  const running = inFlight.get(track.id);
  if (running) return running;

  const work = find(track)
    .then((found) => {
      cache.set(track.id, { at: Date.now(), track: found });
      return found;
    })
    .finally(() => inFlight.delete(track.id));

  inFlight.set(track.id, work);
  return work;
}

/** Songs are looked up a few at a time so a release cannot flood the APIs. */
export const RELEASE_CHUNK = 4;

export interface ReleaseLookup {
  /** Called with each match, in track order, once its chunk has answered. */
  onMatch?: (track: Track) => void;
  /** Return false to stop: the listener started something else. */
  stillWanted?: () => boolean;
  /** Most missing songs to look up in one pass. */
  limit?: number;
}

/**
 * Looks up a whole album or playlist in track order, a few songs at a time,
 * and reports each match as it lands. That lets a release start playing while
 * the songs that need one are still being matched.
 */
export async function resolveRelease(
  tracks: readonly Track[],
  options: ReleaseLookup = {},
): Promise<Track[]> {
  const limit = Math.max(0, options.limit ?? 30);
  const wanted = tracks.filter(needsFullAudio).slice(0, limit);
  const found: Track[] = [];

  for (let index = 0; index < wanted.length; index += RELEASE_CHUNK) {
    if (options.stillWanted && !options.stillWanted()) break;
    const chunk = wanted.slice(index, index + RELEASE_CHUNK);
    const matches = await Promise.all(chunk.map((track) => fullAudioFor(track)));
    for (const track of matches) {
      if (!track) continue;
      found.push(track);
      options.onMatch?.(track);
    }
  }

  return found;
}

export interface PlaylistResolution {
  /** Songs that play here, in the order they were asked for. */
  tracks: Track[];
  /** Songs with no open upload of the same recording. */
  missing: Track[];
}

/**
 * Turns an imported playlist into a set Anniefy can play itself. Every song is
 * matched to a full independent upload of the same recording, the playlist's
 * own order is kept, and songs with no open upload come back in `missing`
 * instead of being handed to another app's player.
 */
export async function resolvePlaylist(
  tracks: readonly Track[],
  options: ReleaseLookup & { onProgress?: (done: number, total: number) => void } = {},
): Promise<PlaylistResolution> {
  const limit = Math.max(0, options.limit ?? 40);
  const wanted = tracks.filter(needsFullAudio).slice(0, limit);
  const total = wanted.length;
  const found = new Map<string, Track>();

  // Songs already playable keep their place and cost no lookup.
  for (const track of tracks) {
    if (!needsFullAudio(track)) found.set(track.id, track);
  }

  let done = 0;
  options.onProgress?.(0, total);
  for (let index = 0; index < wanted.length; index += RELEASE_CHUNK) {
    if (options.stillWanted && !options.stillWanted()) break;
    const chunk = wanted.slice(index, index + RELEASE_CHUNK);
    const matches = await Promise.all(chunk.map((track) => fullAudioFor(track)));
    for (const match of matches) {
      if (!match) continue;
      found.set(match.id, match);
      options.onMatch?.(match);
    }
    done += chunk.length;
    options.onProgress?.(Math.min(done, total), total);
  }

  const playable: Track[] = [];
  const missing: Track[] = [];
  const seen = new Set<string>();
  for (const track of tracks) {
    if (seen.has(track.id)) continue;
    seen.add(track.id);
    const resolved = found.get(track.id) ?? track;
    if (resolved.playable && resolved.audioUrl) playable.push(resolved);
    else missing.push(track);
  }

  return { tracks: playable, missing };
}

/** Tests and a hard refresh need a clean slate. */
export function clearFullAudioCache(): void {
  cache.clear();
  inFlight.clear();
}
