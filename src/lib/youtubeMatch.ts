import type { Track, YoutubeMatch } from '../types';
import { normalize, tokens } from './match';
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
 *
 * Searching is free first: YouTube Music's public search needs no key and no
 * quota, so it answers every lookup. The YouTube Data API is only asked when
 * that function is not deployed, because each of its searches costs 100 of the
 * 10 000 free units a day. Answers are remembered for half an hour in memory
 * and for days on the device, so a re-import or a second set costs nothing.
 */

const VARIANT =
  /\b(remix|remixed|cover|rework|reworked|bootleg|mashup|medley|karaoke|instrumental|acapella|acoustic|sped up|speed up|slowed|reverb|nightcore|8d|live|concert|performance|reaction|tutorial|lesson|parody|tribute)\b/i;

const MIN_SCORE = 0.8;
const DEFAULT_RESULTS = 10;
const CACHE_TTL = 30 * 60_000;
/** A miss is remembered for hours, not half an hour: it saves the same search. */
const MISS_TTL = 6 * 3600_000;
const STORE_KEY = 'anniefy.youtube.matches.v1';
const STORE_MAX = 500;
const VIDEO_ID = /^[A-Za-z0-9_-]{6,}$/;

interface Cached {
  at: number;
  match: YoutubeMatch | null;
  reason: string | null;
}

const cache = new Map<string, Cached>();
let loaded = false;

/** The word that makes an upload a different recording, if it has one. */
export function variantOf(value: string | null | undefined): string | null {
  return (value ?? '').match(VARIANT)?.[0]?.toLowerCase() ?? null;
}

/**
 * Ten percent of the song, or fifteen seconds, for a different master, an
 * intro or a silent tail. A remix or an extended edit is further off than
 * that, and its own word is refused by `VARIANT` anyway.
 */
function durationAgrees(wantMs: number, haveMs: number): boolean {
  if (!wantMs || !haveMs) return true;
  return Math.abs(wantMs - haveMs) <= Math.max(15_000, wantMs * 0.1);
}

/** "Song (feat. X) [Remastered]" → "Song", for comparing words only. */
function plainTitle(value: string): string {
  return (value ?? '')
    .replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Spotify entries often keep the upload's own title, which names the song and
 * a credit or a video tag after it. Only those tags are dropped; a version word
 * is checked on the raw title, so nothing here can hide a remix or a cover.
 */
function matchTitle(value: string): string {
  return plainTitle(value)
    .replace(/\s+(?:feat\.?|ft\.?|featuring|prod\.?)\s+.*$/i, '')
    .replace(/\s+with\s+.*$/i, '')
    .replace(/\s+_\s+.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SongCredit {
  title: string;
  artist: string;
}

/**
 * The song as an upload would name it. An imported title like "Marshmello -
 * Summer (Official Music Video)" already carries the artist, and a playlist
 * entry copied from a lyric video keeps the uploader in the artist field. When
 * the part before the dash is not the stored artist, it is read as the credit,
 * so the search asks for the real act instead of the channel.
 */
export function songCredit(track: Track): SongCredit {
  const raw = (track.title ?? '').trim();
  const split = raw.match(/^(.{2,70}?)\s+[-–—]\s+(.{2,})$/);
  if (split) {
    const left = split[1].trim();
    const leftWords = tokens(left);
    const artistWords = new Set(tokens(track.artist.split(',')[0] ?? ''));
    const shared = leftWords.filter((word) => artistWords.has(word)).length;
    const overlap = shared / Math.max(1, artistWords.size);
    // "Song - Con Artist" and "Song - From the Film" keep the song on the
    // left; a number there is a title ("10:35 - Artist"), not a credit.
    const connector = /^(con|with|feat|ft|from|en|de|del|the|a|an|and|y|&|vs|live|remix|version|acoustic|instrumental)\b/i;
    if (
      leftWords.length > 0 &&
      leftWords.length <= 6 &&
      !/^\d/.test(left) &&
      overlap < 0.5 &&
      !connector.test(split[2].trim())
    ) {
      return { title: split[2].trim(), artist: left };
    }
  }
  return { title: raw, artist: track.artist };
}

function fraction(want: readonly string[], have: ReadonlySet<string>): number {
  if (want.length === 0) return 0;
  let hits = 0;
  for (const token of want) if (have.has(token)) hits += 1;
  return hits / want.length;
}

/** Everything an upload says about itself: its title, its artist and its channel. */
function creditOf(candidate: Track): Set<string> {
  return new Set([
    ...tokens(plainTitle(candidate.title)),
    ...tokens(candidate.artist),
    ...tokens(candidate.attribution ?? ''),
  ]);
}

/**
 * How much an upload looks like the song asked for, 0..1. The artist is read
 * from the title, the artist field and the channel name, so an official upload
 * on a label channel still counts.
 */
export function scoreOf(original: Track, candidate: Track): number {
  const want = songCredit(original);
  const wantTitle = tokens(matchTitle(want.title));
  if (wantTitle.length === 0) return 0;

  const have = creditOf(candidate);
  const titleScore = fraction(wantTitle, have);
  const primary = want.artist.split(',')[0]?.trim() ?? '';
  const wantArtist = tokens(primary);
  // The artist field is the strongest credit; the channel name and an
  // "Artist - Song" title are good evidence too, a little weaker.
  const byArtist = fraction(wantArtist, new Set(tokens(candidate.artist)));
  const byCredit = fraction(
    wantArtist,
    new Set([...tokens(candidate.attribution ?? ''), ...tokens(plainTitle(candidate.title))]),
  );
  const artistScore = wantArtist.length > 0 ? Math.max(byArtist, byCredit * 0.85) : 1;

  if (titleScore < 0.7) return 0;
  if (artistScore < 0.5) return 0;

  // An identical title with the right artist is as certain as it gets.
  if (normalize(matchTitle(candidate.title)) === normalize(matchTitle(want.title))) {
    return Math.max(0.9, titleScore * 0.6 + artistScore * 0.4);
  }
  return titleScore * 0.6 + artistScore * 0.4;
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

  let best: { candidate: Track; score: number; drift: number } | null = null;
  for (const candidate of candidates) {
    if (!VIDEO_ID.test(candidate.sourceId)) continue;
    const version = variantOf(candidate.title) ?? variantOf(candidate.attribution);
    // A remix or a live take is a different recording.
    if (version && version !== wantedVersion) continue;
    if (!durationAgrees(original.durationMs, candidate.durationMs)) continue;

    const score = scoreOf(original, candidate);
    if (score < MIN_SCORE) continue;

    const drift = original.durationMs && candidate.durationMs
      ? Math.abs(original.durationMs - candidate.durationMs)
      : Number.MAX_SAFE_INTEGER;
    if (!best || score > best.score || (score === best.score && drift < best.drift)) {
      best = { candidate, score, drift };
    }
  }
  return best ? candidateMatch(best.candidate) : null;
}

export interface CandidateSearch {
  candidates: Track[];
  /** A sentence when nothing could be searched, null on success. */
  problem: string | null;
  /** Which catalogue answered, so quota spending stays visible to the caller. */
  via: 'ytmusic' | 'data' | null;
}

function message(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'YouTube could not be reached. Check the connection and try again.';
}

/**
 * Searches YouTube for a song. YouTube Music is asked first because it needs no
 * key and no quota, and its answer is final: an honest empty list stays empty
 * instead of spending 100 units of the Data API quota on the same words. The
 * Data API is the fallback when the Music function is not deployed.
 */
export async function searchCandidates(
  query: string,
  limit = DEFAULT_RESULTS,
  signal?: AbortSignal,
): Promise<CandidateSearch> {
  const term = query.trim();
  if (!term) {
    return { candidates: [], problem: 'Type a song title and artist to search for.', via: null };
  }

  try {
    const found = await ytmusic.search(term, Math.max(limit, 10), signal);
    return {
      candidates: found,
      problem: found.length > 0 ? null : 'YouTube Music returned no songs for that search.',
      via: 'ytmusic',
    };
  } catch (error) {
    if (!youtube.youtubeEnabled()) {
      return {
        candidates: [],
        problem:
          message(error) ??
          'YouTube search needs VITE_YOUTUBE_API_KEY, or the YouTube Music function.',
        via: null,
      };
    }
    try {
      const found = await youtube.searchTracks(term, Math.max(limit, 10), signal);
      return {
        candidates: found,
        problem: found.length > 0 ? null : 'YouTube returned no videos for that song.',
        via: 'data',
      };
    } catch (problem) {
      return { candidates: [], problem: message(problem), via: 'data' };
    }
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

/** The wordings tried, in order, when the first search finds nothing usable. */
export function searchQueries(track: Track): string[] {
  const credit = songCredit(track);
  const primary = credit.artist.split(',')[0]?.trim() ?? '';
  const clean = matchTitle(credit.title) || credit.title;
  const first = `${clean} ${primary}`.trim();
  const audio = `${clean} ${primary} official audio`.trim();
  const titleOnly = clean;
  return [...new Set([first, audio, titleOnly].filter(Boolean))];
}

function keyOf(track: Track): string {
  return `${normalize(track.title)}|${normalize(track.artist.split(',')[0] ?? '')}`;
}

function loadStore(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Record<string, Cached>;
    for (const [key, entry] of Object.entries(saved)) {
      if (entry && typeof entry.at === 'number') cache.set(key, entry);
    }
  } catch {
    // Private mode or no storage: the memory cache still works for this visit.
  }
}

function saveStore(): void {
  try {
    const entries = [...cache.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, STORE_MAX);
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // A full or absent store is not an error.
  }
}

function remember(key: string, match: YoutubeMatch | null, reason: string | null): YouTubeMatchResult {
  cache.set(key, { at: Date.now(), match, reason });
  saveStore();
  return { match, reason };
}

/** Finds and remembers the upload for one song. A hit is reused for half an hour. */
export async function matchOnYouTube(
  track: Track,
  options: { signal?: AbortSignal; fresh?: boolean } = {},
): Promise<YouTubeMatchResult> {
  const known = existingMatch(track);
  if (known) return { match: known, reason: null };
  loadStore();

  const key = keyOf(track);
  const hit = cache.get(key);
  if (!options.fresh && hit) {
    const ttl = hit.match ? CACHE_TTL : MISS_TTL;
    if (Date.now() - hit.at < ttl) return { match: hit.match, reason: hit.reason };
  }

  const queries = searchQueries(track);
  let reason: string | null = null;
  let sawCandidates = false;

  for (let attempt = 0; attempt < 2 && attempt < queries.length; attempt += 1) {
    const search = await searchCandidates(queries[attempt], DEFAULT_RESULTS, options.signal);
    const match = search.candidates.length > 0 ? pickMatch(track, search.candidates) : null;
    if (match) return remember(key, match, null);

    sawCandidates = sawCandidates || search.candidates.length > 0;
    reason = search.problem;
    // Every extra wording costs 100 quota units when the free Music search is
    // not there, so one fallback is all the Data API gets.
    if (search.via === 'data') break;
    // A second wording only helps when the first found nothing at all.
    if (search.candidates.length > 0) break;
  }

  return remember(
    key,
    null,
    reason ??
      (sawCandidates
        ? 'No YouTube upload of this song was close enough. Open the track menu and choose another upload.'
        : 'YouTube returned no videos for that song.'),
  );
}

/** Tests and a hard refresh need a clean slate. */
export function clearMatchCache(): void {
  cache.clear();
  loaded = true;
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    // Nothing to clear.
  }
}
