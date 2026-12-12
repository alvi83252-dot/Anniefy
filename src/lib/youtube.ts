import type { Playlist, Track } from '../types';

/**
 * YouTube is where most recordings officially live, including the major-label
 * ones Deezer only previews. The Data API supplies the catalogue — search,
 * titles, artwork, running times and whole playlists — and YouTube's own
 * embedded player supplies the audio.
 *
 * Nothing here downloads, extracts or re-hosts a single byte of audio: the
 * rights holder's upload plays inside YouTube's player, with its ads, which is
 * what makes the full song legal to offer. Embedding the official player is
 * expressly permitted; pulling the stream out of it is not.
 *
 * Quota matters: a search costs 100 of the 10,000 free units a day, while a
 * playlist page costs 1. So searches are cached and budgeted, and playlist
 * imports are effectively free.
 */

const API = 'https://www.googleapis.com/youtube/v3';
/** YouTube's "Music" category, so a search returns songs rather than vlogs. */
const MUSIC_CATEGORY = '10';
const TTL = 10 * 60_000;
/** What one search costs against the daily quota. */
const SEARCH_COST = 100;
const DAILY_UNITS = 10_000;
/** A fifth of the quota is kept back so playlist imports keep working. */
const SEARCH_UNITS_BUDGET = DAILY_UNITS * 0.8;
const MAX_ITEMS = 10_000;
const PAGE_SIZE = 50;

const SPEND_KEY = 'anniefy.youtube.spend.v1';

export function youtubeKey(): string | undefined {
  const key = import.meta.env.VITE_YOUTUBE_API_KEY;
  return typeof key === 'string' && key.trim().length > 0 ? key.trim() : undefined;
}

/** The source page hides YouTube until a key is configured. */
export function youtubeEnabled(): boolean {
  return Boolean(youtubeKey());
}

interface Spend {
  day: string;
  units: number;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function readSpend(): Spend {
  try {
    const raw = localStorage.getItem(SPEND_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Spend;
      if (parsed.day === today()) return parsed;
    }
  } catch {
    // Private mode or no storage: the budget simply is not tracked.
  }
  return { day: today(), units: 0 };
}

function noteSpend(units: number): void {
  try {
    const spend = readSpend();
    localStorage.setItem(SPEND_KEY, JSON.stringify({ day: today(), units: spend.units + units }));
  } catch {
    // Tracking is a courtesy, not a requirement.
  }
}

function budgetLeft(): number {
  return SEARCH_UNITS_BUDGET - readSpend().units;
}

interface YouTubeErrorBody {
  error?: { message?: string; errors?: { reason?: string }[] };
}

async function failure(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as YouTubeErrorBody;
    const reason = body.error?.errors?.[0]?.reason ?? '';
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      return 'YouTube’s daily quota is used up; it resets at midnight Pacific. Other sources still answered.';
    }
    if (reason === 'keyInvalid' || reason === 'badRequest') {
      return 'YouTube rejected the API key. Check VITE_YOUTUBE_API_KEY.';
    }
    if (reason === 'ipRefererBlocked' || reason === 'forbidden') {
      return 'That YouTube key does not allow this site. Add the site’s address under the key’s website restrictions.';
    }
    if (body.error?.message) return `YouTube: ${body.error.message}`;
  } catch {
    // Not a JSON error body.
  }
  return `YouTube request failed (${res.status}).`;
}

async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  const key = youtubeKey();
  if (!key) throw new Error('YouTube needs an API key: set VITE_YOUTUBE_API_KEY.');
  const res = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}key=${key}`, { signal });
  if (!res.ok) throw new Error(await failure(res));
  return (await res.json()) as T;
}

interface Thumbnail {
  url?: string;
  width?: number;
}

interface Snippet {
  title?: string;
  channelTitle?: string;
  channelId?: string;
  publishedAt?: string;
  description?: string;
  thumbnails?: Record<string, Thumbnail>;
  resourceId?: { videoId?: string };
}

interface VideoItem {
  id?: string;
  snippet?: Snippet;
  contentDetails?: { duration?: string };
}

interface SearchItem {
  id?: { videoId?: string };
  snippet?: Snippet;
}

interface SearchList {
  items?: SearchItem[];
}

interface VideoList {
  items?: VideoItem[];
}

interface PlaylistItem {
  snippet?: Snippet;
  contentDetails?: { videoId?: string };
}

interface PlaylistItemList {
  items?: PlaylistItem[];
  nextPageToken?: string;
}

interface PlaylistMeta {
  id?: string;
  snippet?: Snippet;
  contentDetails?: { itemCount?: number };
}

interface PlaylistMetaList {
  items?: PlaylistMeta[];
}

const cache = new Map<string, { at: number; value: unknown }>();

/** The largest image YouTube offers for an upload. */
export function bestArt(snippet: Snippet | undefined): string | null {
  const thumbs = snippet?.thumbnails;
  if (!thumbs) return null;
  for (const size of ['maxres', 'standard', 'high', 'medium', 'default']) {
    const url = thumbs[size]?.url;
    if (url) return url;
  }
  return null;
}

/** ISO-8601 durations ("PT3M24S") are what the Data API reports. */
export function parseDuration(value: string | undefined): number {
  if (!value) return 0;
  const match = value.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (!match) return 0;
  const [, days, hours, minutes, seconds] = match;
  return Math.round(
    ((Number(days) || 0) * 86_400 +
      (Number(hours) || 0) * 3_600 +
      (Number(minutes) || 0) * 60 +
      (Number(seconds) || 0)) *
      1000,
  );
}

/**
 * Upload titles carry a lot that is not the song: "The Weeknd - Blinding
 * Lights (Official Video) (4K Remaster)". Only those tags are dropped, so a
 * remix or live take keeps the words that identify it.
 */
const NOISE =
  /\s*[([][^)\]]*\b(official|lyrics?|lyric video|audio|video|visuali[sz]er|hd|hq|uhd|4k|8k|explicit|clean|remaster(ed)?|m\/v|mv|out now)\b[^)\]]*[)\]]/gi;

export function readCredit(rawTitle: string, channel: string): { title: string; artist: string } {
  const cleaned = (rawTitle || '').replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || (rawTitle || '').trim();
  // "Artist - Song" is the convention on official and lyric channels alike, and
  // it credits the right artist even when the uploader is a lyrics channel.
  const split = cleaned.match(/^(.{2,70}?)\s+[-–—]\s+(.{2,})$/);
  if (split) return { artist: split[1].trim(), title: split[2].trim() };

  // Some channels credit with a bar instead: "Artist | Song | Official Lyric
  // Video". The first two segments are the credit, the rest describe the upload.
  const segments = cleaned
    .split(/\s*(?:\||\/\/|•)\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const [credit, song] = segments;
  if (credit && song && credit.length <= 60 && !/^(official|lyrics?|audio|video|hd|4k)\b/i.test(song)) {
    return { artist: credit, title: song };
  }

  const artist = (channel || '')
    .replace(/\s*[-–—]\s*topic$/i, '')
    .replace(/\s*vevo$/i, '')
    .replace(/\s*official$/i, '')
    .trim();
  return { title: cleaned, artist: artist || 'YouTube' };
}

function toTrack(videoId: string, snippet: Snippet, durationMs: number): Track {
  const credit = readCredit(snippet.title ?? '', snippet.channelTitle ?? '');
  const page = `https://www.youtube.com/watch?v=${videoId}`;
  return {
    id: `youtube:${videoId}`,
    source: 'youtube',
    sourceId: videoId,
    title: credit.title,
    artist: credit.artist,
    artistId: null,
    album: null,
    albumId: null,
    art: bestArt(snippet),
    durationMs: Math.max(0, durationMs),
    genre: null,
    mood: null,
    year: (snippet.publishedAt ?? '').slice(0, 4) || null,
    license: 'YouTube · full song in YouTube’s official player',
    attribution: snippet.channelTitle ?? null,
    permalink: page,
    externalUrl: page,
    // YouTube serves the audio, never Anniefy: no file is ever fetched here.
    audioUrl: null,
    playable: false,
    streamKind: 'external',
    popularity: null,
  };
}

/** Durations live on the video resource, so a page of ids costs one more call. */
async function withDurations(
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, { snippet: Snippet; ms: number }>> {
  const found = new Map<string, { snippet: Snippet; ms: number }>();
  for (let index = 0; index < ids.length; index += PAGE_SIZE) {
    const chunk = ids.slice(index, index + PAGE_SIZE);
    const body = await api<VideoList>(
      `/videos?part=snippet,contentDetails&id=${chunk.join(',')}&maxResults=${PAGE_SIZE}`,
      signal,
    );
    for (const item of body.items ?? []) {
      if (!item.id || !item.snippet) continue;
      found.set(item.id, { snippet: item.snippet, ms: parseDuration(item.contentDetails?.duration) });
    }
  }
  return found;
}

/** Searches YouTube's music catalogue; each result plays in full in its player. */
export async function searchTracks(query: string, limit = 20, signal?: AbortSignal): Promise<Track[]> {
  const term = query.trim();
  if (!term || !youtubeEnabled()) return [];

  const size = Math.min(25, Math.max(1, limit));
  const cacheKey = `search:${size}:${term.toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL) return hit.value as Track[];

  if (budgetLeft() < SEARCH_COST) {
    throw new Error('YouTube’s search allowance for today is used up; it resets at midnight Pacific.');
  }

  const body = await api<SearchList>(
    `/search?part=snippet&type=video&videoCategoryId=${MUSIC_CATEGORY}&maxResults=${size}` +
      `&q=${encodeURIComponent(term)}&safeSearch=none`,
    signal,
  );
  noteSpend(SEARCH_COST);

  const ids = (body.items ?? [])
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];

  const details = await withDurations(ids, signal);
  noteSpend(Math.ceil(ids.length / PAGE_SIZE));

  const tracks = ids
    .map((id) => {
      const detail = details.get(id);
      return detail ? toTrack(id, detail.snippet, detail.ms) : null;
    })
    .filter((track): track is Track => Boolean(track));

  cache.set(cacheKey, { at: Date.now(), value: tracks });
  return tracks;
}

/** Accepts a playlist link (with `list=`), a share link or the bare id. */
export function youtubePlaylistId(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  // The short account lists (WL, LL, LM) are matched too, so they get their own
  // explanation instead of a generic "not a playlist".
  const fromUrl = value.match(/[?&]list=([A-Za-z0-9_-]{2,})/);
  if (fromUrl) return fromUrl[1];
  if (/^[A-Za-z0-9_-]{10,}$/.test(value)) return value;
  return null;
}

/** The video behind a track, for the player and for links. */
export function youtubeVideoId(track: Track): string | null {
  // A song matched to an upload carries the id directly.
  const matched = track.youtube?.videoId;
  if (matched && /^[A-Za-z0-9_-]{6,}$/.test(matched)) return matched;
  if (
    (track.source === 'youtube' || track.source === 'ytmusic') &&
    /^[A-Za-z0-9_-]{6,}$/.test(track.sourceId)
  ) {
    return track.sourceId;
  }
  const link = track.externalUrl ?? track.permalink ?? '';
  const match = link.match(/(?:youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{6,})/);
  return match ? match[1] : null;
}

export interface YoutubeImport {
  playlist: Playlist;
  /** Songs stored. */
  total: number;
  /** How many the playlist page says it holds, so a short read is visible. */
  reported: number;
}

export interface YoutubeImportOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/**
 * Reads a whole playlist, every page of it, and returns it with real titles,
 * artwork and running times. A 500-song playlist costs about 20 quota units,
 * so nothing is truncated to save quota.
 */
export async function importYoutubePlaylist(
  input: string,
  options: YoutubeImportOptions = {},
): Promise<YoutubeImport> {
  const id = youtubePlaylistId(input);
  if (!id) throw new Error('Paste a YouTube playlist link that contains “list=…”, or the playlist id itself.');
  if (!youtubeEnabled()) throw new Error('YouTube needs an API key: set VITE_YOUTUBE_API_KEY.');
  if (/^(WL|LL|LM)$/.test(id)) {
    throw new Error('Watch Later, Liked Songs and mixes belong to an account, so YouTube will not share them. Open a normal playlist and copy its link instead.');
  }

  const meta = await api<PlaylistMetaList>(
    `/playlists?part=snippet,contentDetails&id=${id}&maxResults=1`,
    options.signal,
  );
  const info = meta.items?.[0];
  if (!info) throw new Error('That playlist is private, deleted or empty.');
  const reported = info.contentDetails?.itemCount ?? 0;

  // Read every page. Playlists cap at 10,000 items and each page costs 1 unit,
  // so following nextPageToken to the end is affordable and nothing is missed.
  const ids: string[] = [];
  let token: string | undefined;
  while (ids.length < MAX_ITEMS) {
    if (options.signal?.aborted) throw new Error('Import cancelled.');
    const page = await api<PlaylistItemList>(
      `/playlistItems?part=snippet,contentDetails&playlistId=${id}&maxResults=${PAGE_SIZE}` +
        (token ? `&pageToken=${encodeURIComponent(token)}` : ''),
      options.signal,
    );
    noteSpend(1);
    for (const item of page.items ?? []) {
      const videoId = item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId;
      const title = item.snippet?.title ?? '';
      // Private and deleted entries keep a slot in a playlist but have no video.
      if (!videoId || /^(Private|Deleted) video$/i.test(title)) continue;
      ids.push(videoId);
    }
    options.onProgress?.(ids.length, Math.max(reported, ids.length));
    if (!page.nextPageToken) break;
    token = page.nextPageToken;
  }

  if (ids.length === 0) throw new Error('That playlist has no playable videos in it.');

  const details = await withDurations(ids, options.signal);
  noteSpend(Math.ceil(ids.length / PAGE_SIZE));

  const tracks: Track[] = [];
  for (const videoId of ids) {
    const detail = details.get(videoId);
    if (detail) tracks.push(toTrack(videoId, detail.snippet, detail.ms));
    options.onProgress?.(tracks.length, Math.max(reported, ids.length, tracks.length));
  }
  if (tracks.length === 0) throw new Error('YouTube did not return any of that playlist’s videos.');

  const now = Date.now();
  const channel = info.snippet?.channelTitle?.trim() || null;
  const first = tracks[0];
  return {
    playlist: {
      id: `youtube:${id}`,
      name: info.snippet?.title?.trim() || 'YouTube playlist',
      description:
        info.snippet?.description?.trim() ||
        `Imported from YouTube${channel ? ` · ${channel}` : ''}. Every song plays in full in YouTube’s official player, inside Anniefy.`,
      cover: bestArt(info.snippet) ?? first?.art ?? null,
      tracks,
      isPublic: true,
      ownerId: null,
      kind: 'imported',
      provider: `YouTube${channel ? ` · ${channel}` : ' playlist'}`,
      externalUrl: `https://www.youtube.com/playlist?list=${id}`,
      createdAt: now,
      updatedAt: now,
    },
    total: tracks.length,
    reported: Math.max(reported, ids.length),
  };
}

/** Tests and a hard refresh need a clean slate. */
export function clearYoutubeCache(): void {
  cache.clear();
}
