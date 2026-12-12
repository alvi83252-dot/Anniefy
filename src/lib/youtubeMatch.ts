import type { Track, YoutubeMatch } from '../types';
import { bestMatch, matchScore } from './match';
import * as ytmusic from './providers/ytmusic';
import * as youtube from './youtube';

/**
 * Matches an imported song (a Spotify track, for example) to its own YouTube
 * upload, so it can play in full inside YouTube's official player.
 *
 * The match is deliberately conservative. The title must overlap strongly, the
 * artist must appear in the upload's credit, and the running time must agree.
 * Remixes, live takes, covers and sped-up edits are different recordings, so
 * one is only accepted when the song asked for is that version too. When no
 * upload passes, the caller gets `null` and a reason — never a substitute.
 */

const VARIANT =
  /\b(remix|remixed|cover|rework|reworked|bootleg|mashup|medley|karaoke|instrumental|acapella|acoustic|sped up|speed up|slowed|reverb|nightcore|8d|live|concert|performance|reaction|tutorial|lesson|parody|tribute)\b/i;

const MIN_SCORE = 0.8;
const DEFAULT_RESULTS = 8;
const CACHE_TTL = 30 * 60_000;
const VIDEO_ID = /^[A-Za-z0-9_-]{6,}$/;

interface Cached {
  at: number;
  match: YoutubeMatch | null;
  reason: string | null;
}

const cache = new Map<string, Cached>();

/** The word that makes an upload a different recording, if it has one. */
export function variantOf(value: string | null | undefined): string | null {
  return (value ?? '').match(VARIANT)?.[0]?.toLowerCase() ?? null;
}

/** Six seconds of slack, or 8% of the song, for ad-break and intro differences. */
function durationAgrees(wantMs: number, haveMs: number): boolean {
  if (!wantMs || !haveMs) return true;
  return Math.abs(wantMs - haveMs) <= Math.max(12_000, wantMs * 0.08);
}

/** A search result as a match, without judging whether it is the right one. */
export function candidateMatch(candidate: Track): YoutubeMatch | null {
  if (!VIDEO_ID.test(candidate.sourceId)) return null;
  return {
    videoId: candidate.sourceId,
    title: candidate.title,
    artist: candidate.artist,
    art: candidate.art,
    durationMs: candidate.durationMs,
    variant: variantOf(candidate.title) ?? variantOf(candidate.attribution),
  };
}

/**
 * The best honest match for `original` among `candidates`, or null. Tested on
 * its own so the rules stay visible and a wrong version can never slip through.
 */
export function pickMatch(original: Track, candidates: readonly Track[]): YoutubeMatch | null {
  const wantedVersion = variantOf(original.title);

  const eligible = candidates.filter((candidate) => {
    if (!VIDEO_ID.test(candidate.sourceId)) return false;
    const version = variantOf(candidate.title) ?? variantOf(candidate.attribution);
    // A remix or a live take is a different recording.
    if (version && version !== wantedVersion) return false;
    if (!durationAgrees(original.durationMs, candidate.durationMs)) return false;
    return (
      matchScore(
        { title: original.title, artist: original.artist },
        { title: candidate.title, artist: candidate.artist },
      ) >= MIN_SCORE
    );
  });

  const best = bestMatch(
    { title: original.title, artist: original.artist },
    eligible,
    MIN_SCORE,
  );
  return best ? candidateMatch(best.candidate) : null;
}

export interface CandidateSearch {
  candidates: Track[];
  /** A sentence when nothing could be searched, null on success. */
  problem: string | null;
}

function message(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'YouTube could not be reached. Check the connection and try again.';
}

/**
 * Searches YouTube for a song. YouTube Music is asked first because it needs no
 * key and no quota; the Data API is the fallback when the Music function is not
 * deployed or does not answer.
 */
export async function searchCandidates(
  query: string,
  limit = DEFAULT_RESULTS,
  signal?: AbortSignal,
): Promise<CandidateSearch> {
  const term = query.trim();
  if (!term) return { candidates: [], problem: 'Type a song title and artist to search for.' };

  let problem: string | null = null;
  try {
    const found = await ytmusic.search(term, Math.max(limit, 10), signal);
    if (found.length > 0) return { candidates: found, problem: null };
  } catch (error) {
    problem = message(error);
  }

  if (!youtube.youtubeEnabled()) {
    return {
      candidates: [],
      problem: problem ?? 'YouTube search needs VITE_YOUTUBE_API_KEY, or the YouTube Music function.',
    };
  }

  try {
    const found = await youtube.searchTracks(term, Math.max(limit, 10), signal);
    if (found.length > 0) return { candidates: found, problem: null };
    return { candidates: [], problem: 'YouTube returned no videos for that song.' };
  } catch (error) {
    return { candidates: [], problem: message(error) };
  }
}

export interface YouTubeMatchResult {
  match: YoutubeMatch | null;
  /** Why there is no match, in a sentence the UI can show as it is. */
  reason: string | null;
}

/** True when the song already points at an upload, so no search is needed. */
export function existingMatch(track: Track): YoutubeMatch | null {
  if (track.youtube?.videoId && VIDEO_ID.test(track.youtube.videoId)) return track.youtube;
  const own = youtube.youtubeVideoId(track);
  if (!own) return null;
  return {
    videoId: own,
    title: track.title,
    artist: track.artist,
    art: track.art,
    durationMs: track.durationMs,
    variant: variantOf(track.title),
  };
}

/** Finds and remembers the upload for one song. A hit is reused for half an hour. */
export async function matchOnYouTube(
  track: Track,
  options: { signal?: AbortSignal; fresh?: boolean } = {},
): Promise<YouTubeMatchResult> {
  const known = existingMatch(track);
  if (known) return { match: known, reason: null };

  const key = `${track.title}|${track.artist}|${track.durationMs}`.toLowerCase();
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_TTL) {
    return { match: hit.match, reason: hit.reason };
  }

  const primary = track.artist.split(',')[0]?.trim() ?? '';
  const query = `${track.title} ${primary}`.trim();
  const { candidates, problem } = await searchCandidates(query, DEFAULT_RESULTS, options.signal);
  const match = candidates.length > 0 ? pickMatch(track, candidates) : null;
  const reason = match
    ? null
    : problem ??
      'No YouTube upload of this song was close enough. Open the track menu and choose another upload.';

  cache.set(key, { at: Date.now(), match, reason });
  return { match, reason };
}

/** Tests and a hard refresh need a clean slate. */
export function clearMatchCache(): void {
  cache.clear();
}
