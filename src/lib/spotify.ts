import type { Playlist, Track } from '../types';
import { searchTracks } from './audius';
import { bestMatch } from './match';

/**
 * Spotify integration is metadata-only by design:
 *
 *  - Spotify's Web API does not grant audio streaming rights to third-party
 *    apps, and preview URLs are no longer returned for most catalogue tracks.
 *  - So Anniefy imports a playlist's titles, artists, artwork and links, then
 *    matches each track to a *legitimately playable* independent upload on
 *    Audius. Tracks with no honest match stay in the playlist with an "Open in
 *    Spotify" link instead of pretending to stream.
 */

const TOKEN_KEY = 'anniefy.spotify.token';
const VERIFIER_KEY = 'anniefy.spotify.verifier';
const STATE_KEY = 'anniefy.spotify.state';
const SCOPES = 'playlist-read-private playlist-read-collaborative';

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

export function storeSpotifyToken(accessToken: string, expiresInSeconds: number): void {
  const value: SpotifyToken = { accessToken, expiresAt: Date.now() + expiresInSeconds * 1000 };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value));
}

export function clearSpotifyToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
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
  const data = (await res.json()) as { access_token: string; expires_in: number };
  storeSpotifyToken(data.access_token, data.expires_in);
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  return true;
}

async function spotifyFetch<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new Error('That Spotify token has expired. Paste a fresh one or reconnect.');
  if (res.status === 403) throw new Error('This Spotify account cannot read that playlist.');
  if (res.status === 404) throw new Error('Playlist not found. Check the link and its visibility.');
  if (!res.ok) throw new Error(`Spotify request failed (${res.status}).`);
  return (await res.json()) as T;
}

interface SpotifyTrackItem {
  track: null | {
    id: string;
    name: string;
    duration_ms: number;
    preview_url: string | null;
    external_urls?: { spotify?: string };
    artists: { name: string; id: string }[];
    album?: { name: string; release_date?: string; images?: { url: string }[] };
  };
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
  items: (SpotifyTrackItem | null)[];
  next: string | null;
}

export interface ImportResult {
  playlist: Playlist;
  total: number;
  matched: number;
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

export async function importPlaylist({ playlistId, token, onProgress, signal }: ImportOptions): Promise<ImportResult> {
  const meta = await spotifyFetch<SpotifyPlaylistMeta>(`/playlists/${playlistId}`, token);

  const raw: (SpotifyTrackItem | null)[] = [];
  let page = await spotifyFetch<SpotifyTracksPage>(`/playlists/${playlistId}/tracks?limit=100&offset=0`, token);
  raw.push(...page.items);
  let offset = 100;
  while (page.next && offset < 2000) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    page = await spotifyFetch<SpotifyTracksPage>(`/playlists/${playlistId}/tracks?limit=100&offset=${offset}`, token);
    raw.push(...page.items);
    offset += 100;
  }

  const stubs: Track[] = [];
  for (const item of raw) {
    const track = item?.track;
    if (!track) continue;
    stubs.push({
      id: `spotify:${track.id}`,
      source: 'spotify',
      sourceId: track.id,
      title: track.name,
      artist: track.artists.map((a) => a.name).join(', '),
      artistId: track.artists[0] ? `spotify:${track.artists[0].id}` : null,
      album: track.album?.name ?? null,
      albumId: null,
      art: track.album?.images?.[0]?.url ?? null,
      durationMs: track.duration_ms,
      genre: null,
      mood: null,
      year: (track.album?.release_date ?? '').slice(0, 4) || null,
      license: 'Metadata from Spotify — audio not licensed here',
      attribution: track.artists.map((a) => a.name).join(', '),
      permalink: null,
      externalUrl: track.external_urls?.spotify ?? null,
      audioUrl: null,
      playable: false,
    });
  }

  let done = 0;
  const matched = await mapLimit(stubs, 4, async (stub) => {
    if (signal?.aborted) return stub;
    try {
      const candidates = await searchTracks(`${stub.title} ${stub.artist.split(',')[0]}`, 6);
      const playable = candidates.filter((candidate) => candidate.playable);
      const best = bestMatch({ title: stub.title, artist: stub.artist }, playable, 0.78);
      if (best) {
        return {
          ...best.candidate,
          externalUrl: stub.externalUrl,
          art: best.candidate.art ?? stub.art,
          album: best.candidate.album ?? stub.album,
        };
      }
    } catch {
      // A failed match stays a metadata-only entry — never a broken player entry.
    } finally {
      done += 1;
      onProgress?.(done, stubs.length);
    }
    return stub;
  });

  const now = Date.now();
  return {
    playlist: {
      id: `spotify:${playlistId}`,
      name: meta.name,
      description:
        meta.description ||
        `Imported from Spotify${meta.owner?.display_name ? ` · ${meta.owner.display_name}` : ''}. Tracks play where an independent upload exists.`,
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
    matched: matched.filter((track) => track.playable).length,
  };
}
