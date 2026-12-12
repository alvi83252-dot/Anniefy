/**
 * Vercel function that reads a public Spotify playlist's track list.
 *
 * Spotify's Web API needs a token to list a playlist's songs, but its public
 * embed view carries the same list for anyone: the page writes it into
 * `__NEXT_DATA__` so the embed widget can draw it. That page is HTML and sends
 * no CORS header, so a browser cannot read it. This function fetches the page,
 * keeps only the fields a track row needs, and returns them as JSON.
 *
 *   GET /api/spotify?id=3HI23UgK9Vnp085nnHh8jt   →   { name, tracks: [...] }
 *
 * What it returns is catalogue metadata only — id, title, artist, running time,
 * whether Spotify says the song is playable. It never asks for, receives or
 * passes on a single byte of audio: the song plays in the rights holder's own
 * YouTube upload, in YouTube's official player.
 *
 * The public embed carries the first 100 songs, so `truncated` says when the
 * list stopped there; a listener with a longer playlist can paste a token in
 * the app to read every page through Spotify's Web API.
 */

const EMBED = 'https://open.spotify.com/embed/playlist/';
const TIMEOUT_MS = 12_000;
/** The public view stops at 100 rows; there is no total count beside it. */
const PUBLIC_LIMIT = 100;

export interface SpotifySong {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  /** False when Spotify says the recording cannot play in this region. */
  playable: boolean;
}

export interface SpotifyPlaylistView {
  id: string;
  name: string;
  owner: string | null;
  cover: string | null;
  tracks: SpotifySong[];
  /** True when the public view stopped at its 100-song limit. */
  truncated: boolean;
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

const CACHE = 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400';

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

/** Reads the JSON blob the embed page keeps its playlist in. */
export function readNextData(html: string): Json | null {
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/,
  );
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as Json;
  } catch {
    return null;
  }
}

/**
 * Turns the embed page's entity into the few fields the app stores. The page
 * also lists untitled and non-track rows (podcast episodes, local files), so
 * only a real `spotify:track:` row is kept.
 */
export function playlistView(entity: Json | null | undefined, id: string): SpotifyPlaylistView | null {
  if (!entity) return null;
  const rows = Array.isArray(entity.trackList) ? entity.trackList : [];
  const tracks: SpotifySong[] = [];
  for (const row of rows) {
    const uri = typeof row?.uri === 'string' ? row.uri : '';
    const trackId = uri.startsWith('spotify:track:') ? uri.slice('spotify:track:'.length) : '';
    const title = typeof row?.title === 'string' ? row.title.trim() : '';
    if (!/^[A-Za-z0-9]{22}$/.test(trackId) || !title) continue;
    tracks.push({
      id: trackId,
      title,
      artist:
        typeof row?.subtitle === 'string' && row.subtitle.trim()
          ? row.subtitle.trim()
          : 'Unknown artist',
      durationMs: Math.max(0, Number(row?.duration) || 0),
      playable: row?.isPlayable !== false,
    });
  }

  const cover =
    entity.coverArt?.sources?.[0]?.url ?? entity.visualIdentity?.image?.[0]?.url ?? null;

  return {
    id,
    name: (typeof entity.name === 'string' && entity.name.trim()) || 'Spotify playlist',
    owner: typeof entity.subtitle === 'string' && entity.subtitle.trim() ? entity.subtitle.trim() : null,
    cover: typeof cover === 'string' && cover ? cover : null,
    tracks,
    truncated: rows.length >= PUBLIC_LIMIT,
  };
}

async function fetchEmbed(id: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${EMBED}${id}`, {
      signal: controller.signal,
      headers: {
        // The public page answers a plain client; it is not an authenticated request.
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'accept-language': 'en',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    if (res.status === 404) throw new NotFound();
    if (!res.ok) throw new Error(`Spotify answered ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

class NotFound extends Error {}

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

  const id = (first(req.query?.id) ?? '').trim();
  if (!/^[A-Za-z0-9]{22}$/.test(id)) {
    sendJson(res, 400, {
      error: 'bad_request',
      hint: 'Send ?id=<22-character Spotify playlist id>.',
    });
    return;
  }

  try {
    const html = await fetchEmbed(id);
    const data = readNextData(html);
    const view = playlistView(data?.props?.pageProps?.state?.data?.entity, id);
    if (!view || view.tracks.length === 0) {
      sendJson(res, 404, {
        error: 'playlist_not_found',
        hint: 'That playlist is private, deleted or empty, so its public view has no songs.',
      });
      return;
    }
    sendJson(res, 200, view, true);
  } catch (error) {
    if (error instanceof NotFound) {
      sendJson(res, 404, {
        error: 'playlist_not_found',
        hint: 'That playlist is private, deleted or empty, so its public view has no songs.',
      });
      return;
    }
    sendJson(res, 502, { error: 'spotify_unreachable' });
  }
}
