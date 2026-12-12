import type { Playlist, Track } from '../types';
import { matchOnYouTube } from './youtubeMatch';

/**
 * Spotify integration is metadata-first by design:
 *
 *  - Spotify's Web API does not grant audio streaming rights to third-party
 *    apps, so Anniefy imports a playlist's titles, artists, artwork and links,
 *    then matches each song to its own YouTube upload. That upload plays in
 *    full in YouTube's official IFrame player, inside Anniefy. Tracks with no
 *    honest match stay in the playlist, clearly marked, and are left out of a
 *    set.
 *  - The one honest way to hear Spotify's catalogue here is the listener's own
 *    Spotify Premium account, through Spotify's Web Playback SDK. That is the
 *    opt-in player in `lib/spotifyPlayer.ts`; nothing is downloaded, proxied or
 *    re-hosted, and no ad-free playback is invented for a free account.
 *
 *  - Matching is done by `lib/youtubeMatch.ts`: a strong title and artist match
 *    with a running time that agrees, and never a remix, cover or live take in
 *    place of the original.
 */

const TOKEN_KEY = 'anniefy.spotify.token';
const REFRESH_KEY = 'anniefy.spotify.refresh';
const VERIFIER_KEY = 'anniefy.spotify.verifier';
const STATE_KEY = 'anniefy.spotify.state';
/**
 * Reading playlists plus the Web Playback SDK. The streaming scope is refused to
 * anyone without Spotify Premium, which is exactly the rule Anniefy follows.
 */
const SCOPES =
  'playlist-read-private playlist-read-collaborative streaming user-read-email user-read-private user-modify-playback-state';

export interface SpotifyToken {
  accessToken: string;
  expiresAt: number;
}

export function spotifyClientId(): string | undefined {
  const id = import.meta.env.VITE_SPOTIFY_CLIENT_ID;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

export function getSpotifyToken(): SpotifyToken | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpotifyToken;
    if (!parsed.accessToken || parsed.expiresAt < Date.now() + 30_000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function storeSpotifyToken(
  accessToken: string,
  expiresInSeconds: number,
  refreshToken?: string,
): void {
  const value: SpotifyToken = { accessToken, expiresAt: Date.now() + expiresInSeconds * 1000 };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value));
  // PKCE apps get a refresh token too; it keeps the player alive past the hour
  // the access token lasts. It stays in this tab, like the access token.
  if (refreshToken) sessionStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearSpotifyToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

/**
 * A sign-in that cannot be renewed: the refresh token is gone, or Spotify kept
 * answering 401 after a fresh token. Only the listener can fix this.
 */
export class SpotifyAuthError extends Error {
  constructor(
    message = 'Spotify needs you to connect again. Open Settings → Spotify player and press Connect.',
  ) {
    super(message);
    this.name = 'SpotifyAuthError';
  }
}

function readRefreshToken(): string | null {
  try {
    return sessionStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

/**
 * One renewal at a time: four parallel imports and the player must not each
 * spend a request on the same expiring token, and Spotify rotates the refresh
 * token on use — a second renewal with the old one would fail.
 */
let renewal: Promise<string | null> | null = null;

/**
 * A new access token from the refresh token.
 *
 * Follows Spotify's token lifecycle: `null` means the refresh token is dead
 * (400/401 from the token endpoint), so the listener has to authorise again. A
 * thrown error means Spotify is temporarily unavailable (429, 5xx, offline) and
 * the stored tokens are deliberately kept for a later attempt.
 */
function renewSpotifyToken(): Promise<string | null> {
  if (renewal) return renewal;
  const run = (async (): Promise<string | null> => {
    const clientId = spotifyClientId();
    const refreshToken = readRefreshToken();
    if (!clientId || !refreshToken) return null;

    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });
    if (res.status === 400 || res.status === 401) {
      clearSpotifyToken();
      return null;
    }
    if (!res.ok) throw new Error(`Spotify token refresh failed (${res.status}).`);
    const data = (await res.json()) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
    };
    storeSpotifyToken(data.access_token, data.expires_in, data.refresh_token ?? refreshToken);
    return data.access_token;
  })();
  renewal = run.finally(() => {
    renewal = null;
  });
  return renewal;
}

/**
 * A usable access token: the one in this tab, renewed shortly before it expires,
 * or a fresh one minted from the refresh token. Null means the listener has to
 * connect again (or Spotify is briefly unreachable).
 */
export async function spotifyAccessToken(): Promise<string | null> {
  const current = getSpotifyToken();
  if (current) return current.accessToken;
  return renewSpotifyToken().catch(() => null);
}

/**
 * The Spotify recording behind a track, if it names one. Every imported song
 * keeps its Spotify link, so a matched track still carries its Spotify id.
 */
export function spotifyTrackId(track: Track): string | null {
  const fromLink = track.externalUrl?.match(/open\.spotify\.com\/track\/([A-Za-z0-9]{22})/);
  if (fromLink) return fromLink[1];
  if (track.source === 'spotify' && /^[A-Za-z0-9]{22}$/.test(track.sourceId)) return track.sourceId;
  return null;
}

/** Accepts a full URL, a spotify: URI or a bare playlist id. */
export function parsePlaylistId(input: string): string | null {
  const value = input.trim();
  if (/^[A-Za-z0-9]{22}$/.test(value)) return value;
  const url = value.match(/playlist[/:]([A-Za-z0-9]{22})/);
  return url ? url[1] : null;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

export function redirectUri(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}callback`;
}

/** Starts the PKCE authorisation-code flow (no client secret in the browser). */
export async function beginSpotifyLogin(): Promise<void> {
  const clientId = spotifyClientId();
  if (!clientId) throw new Error('No Spotify client id configured. See docs/SPOTIFY.md.');

  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const state = base64Url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: await sha256(verifier),
    state,
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

/** Completes the PKCE flow on /callback. Returns false when the user cancelled. */
export async function completeSpotifyLogin(search: string): Promise<boolean> {
  const params = new URLSearchParams(search);
  const code = params.get('code');
  const error = params.get('error');
  if (error) return false;
  if (!code) return false;

  const clientId = spotifyClientId();
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  const state = sessionStorage.getItem(STATE_KEY);
  if (!clientId || !verifier || state !== params.get('state')) {
    throw new Error('Spotify sign-in could not be verified. Try again.');
  }

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error('Spotify rejected the sign-in. Check the redirect URI in your Spotify app.');
  const data = (await res.json()) as { access_token: string; expires_in: number; refresh_token?: string };
  storeSpotifyToken(data.access_token, data.expires_in, data.refresh_token);
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  return true;
}

/**
 * One Spotify Web API request with the handling Spotify documents: a 401 is
 * never a dead end — renew the token once, retry once, and only then ask the
 * listener to authorise again. A second 401 stops retrying, as it must.
 */
export async function spotifyFetch<T>(path: string, token: string): Promise<T> {
  const call = (value: string) =>
    fetch(`https://api.spotify.com/v1${path}`, {
      headers: { Authorization: `Bearer ${value}` },
    });

  let res = await call(token);
  if (res.status === 401) {
    let renewed: string | null;
    try {
      renewed = await renewSpotifyToken();
    } catch {
      throw new Error('Spotify could not be reached to renew the sign-in. Try again in a moment.');
    }
    if (!renewed) throw new SpotifyAuthError();
    res = await call(renewed);
    if (res.status === 401) {
      clearSpotifyToken();
      throw new SpotifyAuthError(
        'Spotify keeps rejecting this sign-in. Open Settings → Spotify player and press Connect again.',
      );
    }
  }
  if (res.status === 403) throw new Error('This Spotify account cannot read that playlist.');
  if (res.status === 404) throw new Error('Playlist not found. Check the link and its visibility.');
  if (!res.ok) throw new Error(`Spotify request failed (${res.status}).`);
  return (await res.json()) as T;
}

interface SpotifyEntry {
  id: string;
  name: string;
  duration_ms: number;
  external_urls?: { spotify?: string };
  artists: { name: string; id: string }[];
  album?: { name: string; release_date?: string; images?: { url: string }[] };
}

/**
 * An item of a playlist. The entry was called `track` until the 2026 rename and
 * is `item` after it, so both are read.
 */
interface SpotifyTrackItem {
  track?: SpotifyEntry | null;
  item?: SpotifyEntry | null;
}

interface SpotifyPlaylistMeta {
  name: string;
  description?: string;
  images?: { url: string }[];
  owner?: { display_name?: string };
  external_urls?: { spotify?: string };
  tracks?: { total: number };
}

interface SpotifyTracksPage {
  items?: (SpotifyTrackItem | null)[];
  /** How many items the playlist holds; the paging loop is driven by this. */
  total?: number;
  next?: string | null;
}

/** Spotify answers at most 100 items per request. */
const PAGE_SIZE = 100;
/** A playlist holds at most 10,000 items: read all of them, not the first page. */
const MAX_ITEMS = 10_000;

export interface ImportResult {
  playlist: Playlist;
  /** Songs read from the playlist and stored. */
  total: number;
  /** Of those, how many are matched to a YouTube upload. */
  matched: number;
  /** What Spotify says the playlist holds, so a short read can be reported. */
  reported: number;
  /** True when the public view stopped at its 100-song limit. */
  truncated?: boolean;
}

/** One song, in the shape both imports read it in. */
export interface SpotifySong {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  albumId?: string | null;
  art?: string | null;
  durationMs: number;
  year?: string | null;
  spotifyUrl?: string | null;
  artistId?: string | null;
  /** False when Spotify says the recording cannot play in this region. */
  playable?: boolean;
}

/**
 * The stored song. Its Spotify identity is kept in full — id, link, album,
 * cover and running time — and the YouTube match is added next to it, so the
 * order and the metadata of the original playlist never move.
 */
export function spotifyTrack(song: SpotifySong): Track {
  return {
    id: `spotify:${song.id}`,
    source: 'spotify',
    sourceId: song.id,
    title: song.title,
    artist: song.artist,
    artistId: song.artistId ?? null,
    album: song.album ?? null,
    albumId: song.albumId ?? null,
    art: song.art ?? null,
    durationMs: song.durationMs,
    genre: null,
    mood: null,
    year: song.year ?? null,
    license: 'Spotify · matched to an open upload on play',
    attribution: song.artist,
    permalink: null,
    externalUrl: song.spotifyUrl ?? null,
    audioUrl: null,
    playable: false,
    youtube: null,
    matchNote:
      song.playable === false
        ? 'Spotify cannot play this recording in this region, so no upload is expected.'
        : null,
  };
}

/**
 * Matches every song to its own upload and keeps the failed ones in place,
 * marked with the reason. `concurrency` stays small: the free Music search has
 * no quota to spend, but a polite pace keeps a long import from being throttled.
 */
export async function matchSpotifyTracks(
  stubs: readonly Track[],
  options: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal; concurrency?: number } = {},
): Promise<Track[]> {
  let done = 0;
  return mapLimit(stubs, options.concurrency ?? 3, async (stub) => {
    if (options.signal?.aborted) return stub;
    let result: { match: Track['youtube']; reason: string | null } = { match: null, reason: null };
    try {
      result = await matchOnYouTube(stub, { signal: options.signal });
    } catch (error) {
      result = {
        match: null,
        reason: error instanceof Error ? error.message : 'YouTube could not be searched for this song.',
      };
    } finally {
      done += 1;
      options.onProgress?.(done, stubs.length);
    }
    // The Spotify entry keeps its id, title, artist and place in the list; the
    // match is stored beside it, so the original order and metadata never move.
    return result.match
      ? { ...stub, youtube: result.match, matchNote: null }
      : { ...stub, youtube: null, matchNote: result.reason ?? 'No YouTube match found for this song.' };
  });
}

export interface ImportOptions {
  playlistId: string;
  token: string;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await run(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * One page of a playlist's items. `GET /playlists/{id}/tracks` was renamed to
 * `/items` in 2026 and the new name is tried first; a 404 or 403 falls back to
 * the old one, so playlists work on either API generation.
 */
async function playlistPage(
  playlistId: string,
  token: string,
  offset: number,
  signal?: AbortSignal,
): Promise<SpotifyTracksPage> {
  const query = `?limit=${PAGE_SIZE}&offset=${offset}`;
  const paths = [`/playlists/${playlistId}/items`, `/playlists/${playlistId}/tracks`];
  let lastError: unknown = null;
  for (const path of paths) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    try {
      return await spotifyFetch<SpotifyTracksPage>(`${path}${query}`, token);
    } catch (problem) {
      lastError = problem;
      // A dead sign-in will not be answered better by the other endpoint name.
      if (problem instanceof SpotifyAuthError) throw problem;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Spotify request failed.');
}

export async function importPlaylist({ playlistId, token, onProgress, signal }: ImportOptions): Promise<ImportResult> {
  const meta = await spotifyFetch<SpotifyPlaylistMeta>(`/playlists/${playlistId}`, token);
  const reported = meta.tracks?.total ?? 0;

  // Read every page. The loop is driven by the playlist's own count and by the
  // length of each answer, never by `next`: Spotify has answered a whole
  // playlist in one page with `next: null`, and a plain "follow next" loop then
  // stops at the first 100 songs. Offsets advance by what arrived, so a smaller
  // page than asked for can never skip the songs in between.
  const raw: SpotifyEntry[] = [];
  let offset = 0;
  while (offset < MAX_ITEMS) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    const page = await playlistPage(playlistId, token, offset, signal);
    const items = page.items ?? [];
    if (items.length === 0) break;
    for (const item of items) {
      const entry = item?.track ?? item?.item;
      if (entry?.id) raw.push(entry);
    }
    offset += items.length;
    const total = typeof page.total === 'number' && page.total > 0 ? page.total : reported;
    if (total > 0 && offset >= total) break;
    if (total <= 0 && items.length < PAGE_SIZE) break;
  }

  if (raw.length === 0) {
    throw new Error('Spotify returned no songs for that playlist. Check that it is public, or that you own it.');
  }

  const stubs: Track[] = raw.map((track) =>
    spotifyTrack({
      id: track.id,
      title: track.name,
      artist: track.artists.map((a) => a.name).join(', '),
      artistId: track.artists[0] ? `spotify:${track.artists[0].id}` : null,
      album: track.album?.name ?? null,
      art: track.album?.images?.[0]?.url ?? null,
      durationMs: track.duration_ms,
      year: (track.album?.release_date ?? '').slice(0, 4) || null,
      spotifyUrl: track.external_urls?.spotify ?? null,
    }),
  );

  // Three lookups at a time: the free Music search has no quota to spend, so a
  // long playlist finishes quickly without hammering the catalogue.
  const matched = await matchSpotifyTracks(stubs, { onProgress, signal, concurrency: 3 });

  const now = Date.now();
  return {
    playlist: {
      id: `spotify:${playlistId}`,
      name: meta.name,
      description:
        meta.description ||
        `Imported from Spotify${meta.owner?.display_name ? ` · ${meta.owner.display_name}` : ''}. Each song plays in full in YouTube's official player inside Anniefy once it is matched to its own upload.`,
      cover: meta.images?.[0]?.url ?? stubs.find((s) => s.art)?.art ?? null,
      tracks: matched,
      isPublic: false,
      ownerId: null,
      kind: 'imported',
      provider: `Spotify import${meta.owner?.display_name ? ` · ${meta.owner.display_name}` : ''}`,
      externalUrl: meta.external_urls?.spotify ?? `https://open.spotify.com/playlist/${playlistId}`,
      createdAt: now,
      updatedAt: now,
    },
    total: stubs.length,
    matched: matched.filter((track) => Boolean(track.youtube?.videoId)).length,
    reported: Math.max(reported, stubs.length),
  };
}
