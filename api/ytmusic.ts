/**
 * Vercel function that lets Anniefy search YouTube Music.
 *
 * YouTube Music publishes no API of its own: clients such as ytmusicapi speak
 * the same InnerTube endpoint its web app uses. That endpoint wants a POST and
 * answers without a CORS header, so a static page cannot call it. This function
 * makes the call, keeps nothing, and returns only the fields a track row needs.
 *
 *   GET /api/ytmusic?q=oasis%20wonderwall&limit=12   →   { songs: [...] }
 *
 * No key and no OAuth: only the public search is ever asked for. Playback is
 * untouched — every result carries a video id for YouTube's own player, which
 * is the rights holder's upload. Anniefy never requests, extracts or re-hosts a
 * byte of audio.
 *
 * The endpoint is undocumented, so it can change without notice. A plain WEB
 * search on youtube.com is tried when the Music answer yields nothing, and the
 * app's YouTube Data API source stays as the supported fallback.
 */

const MUSIC_SEARCH = 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false';
const WEB_SEARCH = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';
const MUSIC_VERSION = '1.20240701.00.00';
const WEB_VERSION = '2.20240701.00.00';
/**
 * The Music app's "Songs" tab filter. Without it a search mixes in covers,
 * live takes and sped-up edits, which rank above the actual recording.
 */
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA==';
const TIMEOUT_MS = 9_000;
const MAX_SONGS = 30;

/** One row of a search, with nothing about YouTube's response left in it. */
export interface YtSong {
  videoId: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  art: string | null;
}

interface HandlerRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface HandlerResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: unknown) => void;
}

type Json = { [key: string]: any };

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600',
};

const CACHE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

function sendJson(res: HandlerResponse, status: number, body: unknown, cacheable = false): void {
  res.statusCode = status;
  for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', cacheable ? CACHE : 'no-store');
  res.end(JSON.stringify(body));
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Finds every nested object stored under `key`, however deep YouTube puts it. */
function collect(node: unknown, key: string, out: Json[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, key, out);
    return;
  }
  for (const [name, value] of Object.entries(node as Json)) {
    if (name === key && value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(value as Json);
      continue;
    }
    collect(value, key, out);
  }
}

/**
 * YouTube splits text into runs, with the " • " separators as runs of their
 * own, so joining them in order restores the sentence.
 */
function text(value: any): string {
  if (!value || typeof value !== 'object') return '';
  if (typeof value.simpleText === 'string') return value.simpleText.trim();
  if (!Array.isArray(value.runs)) return '';
  return value.runs.map((run: any) => (typeof run?.text === 'string' ? run.text : '')).join('').trim();
}

/** "3:24" or "1:02:03" as milliseconds; anything else is unknown. */
function clock(value: string): number {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return 0;
  const [, a, b, c] = match;
  const seconds = c ? Number(a) * 3_600 + Number(b) * 60 + Number(c) : Number(a) * 60 + Number(b);
  return seconds * 1000;
}

/** The 60px row thumbnail is the same picture as the 544px one. */
function bigger(url: string): string {
  return url.replace(/=w\d+-h\d+/, '=w544-h544').replace(/=s\d+(-c)?$/, '=s544$1');
}

/** The first part of a subtitle names the kind of result, not the artist. */
const KIND = /^(song|video|music video|single|album|ep|playlist|podcast|episode)$/i;
/** Video rows put their popularity where an album would be: "10M views". */
const POPULARITY = /^[\d.,]+[KMB]?\s+(views?|plays?|likes?|subscribers?)$/i;

function videoIdOf(node: Json): string | null {
  const direct = node?.playlistItemData?.videoId;
  const overlay =
    node?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId;
  const id = typeof direct === 'string' ? direct : typeof overlay === 'string' ? overlay : null;
  return id && /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : null;
}

/** Songs, videos and the odd single from a YouTube Music search. */
export function parseMusicSearch(body: unknown): YtSong[] {
  const nodes: Json[] = [];
  collect(body, 'musicResponsiveListItemRenderer', nodes);

  const songs: YtSong[] = [];
  for (const node of nodes) {
    const videoId = videoIdOf(node);
    if (!videoId) continue;

    const columns = (Array.isArray(node.flexColumns) ? node.flexColumns : []).map((column: any) =>
      text(column?.musicResponsiveListItemFlexColumnRenderer?.text),
    );
    const title = columns[0] ?? '';
    if (!title) continue;

    const parts = (columns[1] ?? '')
      .split(/\s*[•·]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);

    let durationMs = 0;
    const meta: string[] = [];
    for (const part of parts) {
      const ms = clock(part);
      if (ms > 0) {
        if (durationMs === 0) durationMs = ms;
      } else {
        meta.push(part);
      }
    }
    if (durationMs === 0) {
      const fixed = (Array.isArray(node.fixedColumns) ? node.fixedColumns : [])
        .map((column: any) => text(column?.musicResponsiveListItemFixedColumnRenderer?.text))
        .find(Boolean) as string | undefined;
      if (fixed) durationMs = clock(fixed);
    }

    // "Song • Oasis • (What's the Story) Morning Glory? • 4:18": the kind of
    // result comes first, then the artist, then the album when the row has one.
    if (meta.length > 0 && KIND.test(meta[0])) meta.shift();
    // After the artist comes the album — when the row has one at all. A view
    // count or a bare year is not a release name.
    const album =
      meta.slice(1).find((part) => !POPULARITY.test(part) && !/^\d{4}$/.test(part)) ?? null;

    const thumbs = node?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
    const art =
      Array.isArray(thumbs) && thumbs.length > 0
        ? bigger(String(thumbs[thumbs.length - 1]?.url ?? '')) || null
        : null;

    songs.push({
      videoId,
      title,
      artist: meta[0] ?? 'YouTube Music',
      album,
      durationMs,
      art,
    });
  }
  return songs;
}

/** The fallback shape: a plain youtube.com search answers with videoRenderer. */
export function parseWebSearch(body: unknown): YtSong[] {
  const nodes: Json[] = [];
  collect(body, 'videoRenderer', nodes);

  const songs: YtSong[] = [];
  for (const node of nodes) {
    const videoId = typeof node.videoId === 'string' ? node.videoId : null;
    if (!videoId || !/^[A-Za-z0-9_-]{6,}$/.test(videoId)) continue;
    const title = text(node.title);
    if (!title) continue;

    const channel = text(node.ownerText) || text(node.longBylineText);
    const thumbs = node?.thumbnail?.thumbnails;
    songs.push({
      videoId,
      title,
      artist: channel.replace(/\s*-\s*Topic$/i, '') || 'YouTube',
      album: null,
      durationMs: clock(text(node.lengthText)),
      art:
        Array.isArray(thumbs) && thumbs.length > 0
          ? String(thumbs[thumbs.length - 1]?.url ?? '') || null
          : null,
    });
  }
  return songs;
}

async function post(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<unknown> {
  const upstream = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  if (!upstream.ok) throw new Error(`YouTube Music answered ${upstream.status}`);
  return upstream.json();
}

function musicSearch(term: string, signal: AbortSignal): Promise<YtSong[]> {
  return post(
    MUSIC_SEARCH,
    {
      context: { client: { clientName: 'WEB_REMIX', clientVersion: MUSIC_VERSION, hl: 'en', gl: 'US' } },
      query: term,
      params: SONGS_ONLY,
    },
    {
      origin: 'https://music.youtube.com',
      referer: 'https://music.youtube.com/',
      'x-youtube-client-name': '67',
      'x-youtube-client-version': MUSIC_VERSION,
    },
    signal,
  ).then(parseMusicSearch);
}

function webSearch(term: string, signal: AbortSignal): Promise<YtSong[]> {
  return post(
    WEB_SEARCH,
    {
      context: { client: { clientName: 'WEB', clientVersion: WEB_VERSION, hl: 'en', gl: 'US' } },
      query: `${term} song`,
    },
    {
      origin: 'https://www.youtube.com',
      referer: 'https://www.youtube.com/',
      'x-youtube-client-name': '1',
      'x-youtube-client-version': WEB_VERSION,
    },
    signal,
  ).then(parseWebSearch);
}

function unique(songs: YtSong[], limit: number): YtSong[] {
  const seen = new Set<string>();
  const out: YtSong[] = [];
  for (const song of songs) {
    if (seen.has(song.videoId)) continue;
    seen.add(song.videoId);
    out.push(song);
    if (out.length >= limit) break;
  }
  return out;
}

export default async function handler(req: HandlerRequest, res: HandlerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return;
  }

  const term = (first(req.query?.q) ?? '').trim();
  if (!term || term.length > 120) {
    sendJson(res, 400, { error: 'bad_request', hint: 'Send ?q=<search words>, up to 120 characters.' });
    return;
  }
  const limit = Math.min(MAX_SONGS, Math.max(1, Number(first(req.query?.limit)) || 12));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let songs: YtSong[] = [];
    let via: 'music' | 'web' | null = null;
    try {
      songs = await musicSearch(term, controller.signal);
      if (songs.length > 0) via = 'music';
    } catch {
      songs = [];
    }
    if (songs.length === 0) {
      songs = await webSearch(term, controller.signal);
      if (songs.length > 0) via = 'web';
    }
    // An honest empty answer is not an outage: the app shows the sources that
    // did find something instead of reporting this one as broken.
    sendJson(res, 200, { songs: unique(songs, limit), via }, true);
  } catch {
    sendJson(res, 502, { error: 'ytmusic_unreachable' });
  } finally {
    clearTimeout(timer);
  }
}
