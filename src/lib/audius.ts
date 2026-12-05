import type { Artist, Playlist, Track } from '../types';

export const AUDIUS_APP = 'Anniefy';
const API = 'https://api.audius.co';

interface ApiUser {
  id: string;
  name: string;
  handle?: string;
  bio?: string;
  profile_picture?: Record<string, string>;
  cover_photo?: Record<string, string>;
  follower_count?: number;
  track_count?: number;
}

interface ApiTrack {
  id: string;
  title?: string;
  duration?: number;
  genre?: string;
  mood?: string;
  release_date?: string;
  permalink?: string;
  is_streamable?: boolean;
  is_delete?: boolean;
  access?: { stream?: boolean; download?: boolean };
  artwork?: Record<string, string>;
  user?: ApiUser;
  playlist_id?: string;
  playlist_name?: string;
}

interface ApiPlaylist {
  id: string;
  playlist_name?: string;
  description?: string;
  artwork?: Record<string, string>;
  is_album?: boolean;
  track_count?: number;
  permalink?: string;
  user?: ApiUser;
  tracks?: ApiTrack[];
  is_delete?: boolean;
  is_private?: boolean;
}

interface Envelope<T> {
  data?: T;
}

const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 5 * 60_000;

function pickArt(artwork?: Record<string, string>): string | null {
  if (!artwork) return null;
  return artwork['480x480'] || artwork['1000x1000'] || artwork['150x150'] || null;
}

async function api<T>(path: string, ttl = TTL): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = `${API}${path}${path.includes('?') ? '&' : '?'}app_name=${AUDIUS_APP}`;
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Audius ${res.status}`);
    const body = (await res.json()) as T;
    cache.set(path, { at: Date.now(), value: body });
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export function clearApiCache(): void {
  cache.clear();
}

export function toTrack(input: ApiTrack | undefined | null): Track | null {
  if (!input?.id || input.is_delete) return null;
  const streamable = input.is_streamable !== false && input.access?.stream !== false;
  return {
    id: `audius:${input.id}`,
    source: 'audius',
    sourceId: input.id,
    title: input.title?.trim() || 'Untitled',
    artist: input.user?.name?.trim() || 'Unknown artist',
    artistId: input.user?.id ? `audius:${input.user.id}` : null,
    album: input.playlist_name ?? null,
    albumId: input.playlist_id ?? null,
    art: pickArt(input.artwork),
    durationMs: Math.round((input.duration ?? 0) * 1000),
    genre: input.genre ?? null,
    mood: input.mood ?? null,
    year: (input.release_date ?? '').slice(0, 4) || null,
    license: 'Artist-uploaded · Audius',
    attribution: input.user?.name ?? null,
    permalink: input.permalink ? `https://audius.co${input.permalink}` : null,
    externalUrl: null,
    audioUrl: streamable ? `${API}/v1/tracks/${input.id}/stream?app_name=${AUDIUS_APP}` : null,
    playable: streamable,
    streamKind: streamable ? 'full' : 'external',
  };
}

export function toArtist(input: ApiUser | undefined | null): Artist | null {
  if (!input?.id) return null;
  return {
    id: `audius:${input.id}`,
    source: 'audius',
    sourceId: input.id,
    name: input.name?.trim() || 'Unknown artist',
    avatar: pickArt(input.profile_picture),
    cover: pickArt(input.cover_photo),
    bio: input.bio ?? null,
    followers: input.follower_count ?? 0,
    trackCount: input.track_count ?? 0,
    permalink: input.handle ? `https://audius.co/${input.handle}` : null,
  };
}

export function toPlaylist(input: ApiPlaylist | undefined | null): Playlist | null {
  if (!input?.id || input.is_delete || input.is_private) return null;
  const tracks = (input.tracks ?? [])
    .map(toTrack)
    .filter((track): track is Track => Boolean(track));
  return {
    id: `audius:${input.id}`,
    name: input.playlist_name?.trim() || 'Untitled playlist',
    description: input.description ?? '',
    cover: pickArt(input.artwork) ?? tracks.find((t) => t.art)?.art ?? null,
    tracks,
    isPublic: true,
    ownerId: null,
    kind: 'audius',
    provider: input.user?.name ? `Audius · ${input.user.name}` : 'Audius',
    externalUrl: input.permalink ? `https://audius.co${input.permalink}` : null,
    createdAt: 0,
    updatedAt: 0,
  };
}

function list<T>(body: Envelope<T[]> | T[]): T[] {
  if (Array.isArray(body)) return body;
  return Array.isArray(body.data) ? body.data : [];
}

export async function trendingTracks(options: { genre?: string; time?: 'week' | 'month' | 'allTime'; limit?: number } = {}): Promise<Track[]> {
  const params = new URLSearchParams({
    time: options.time ?? 'week',
    limit: String(options.limit ?? 24),
  });
  if (options.genre) params.set('genre', options.genre);
  const body = await api<Envelope<ApiTrack[]>>(`/v1/tracks/trending?${params.toString()}`);
  return list(body).map(toTrack).filter((t): t is Track => Boolean(t));
}

export async function undergroundTracks(options: { genre?: string; limit?: number } = {}): Promise<Track[]> {
  const params = new URLSearchParams({ limit: String(options.limit ?? 24) });
  if (options.genre) params.set('genre', options.genre);
  const body = await api<Envelope<ApiTrack[]>>(`/v1/tracks/trending/underground?${params.toString()}`);
  return list(body).map(toTrack).filter((t): t is Track => Boolean(t));
}

export async function searchTracks(query: string, limit = 24): Promise<Track[]> {
  if (!query.trim()) return [];
  const body = await api<Envelope<ApiTrack[]>>(
    `/v1/tracks/search?query=${encodeURIComponent(query.trim())}&limit=${limit}`,
  );
  return list(body).map(toTrack).filter((t): t is Track => Boolean(t));
}

export async function searchArtists(query: string, limit = 12): Promise<Artist[]> {
  if (!query.trim()) return [];
  const body = await api<Envelope<ApiUser[]>>(
    `/v1/users/search?query=${encodeURIComponent(query.trim())}&limit=${limit}`,
  );
  return list(body).map(toArtist).filter((a): a is Artist => Boolean(a));
}

export async function searchPlaylists(query: string, limit = 12): Promise<Playlist[]> {
  if (!query.trim()) return [];
  const body = await api<Envelope<ApiPlaylist[]>>(
    `/v1/playlists/search?query=${encodeURIComponent(query.trim())}&limit=${limit}`,
  );
  return list(body).map(toPlaylist).filter((p): p is Playlist => Boolean(p));
}

export async function trendingPlaylists(limit = 12): Promise<Playlist[]> {
  const body = await api<Envelope<ApiPlaylist[]>>(`/v1/playlists/trending?time=week&limit=${limit}`);
  return list(body).map(toPlaylist).filter((p): p is Playlist => Boolean(p));
}

export async function getPlaylist(id: string): Promise<Playlist | null> {
  const body = await api<Envelope<ApiPlaylist[]>>(`/v1/playlists/${encodeURIComponent(id)}`, 60_000);
  return toPlaylist(list(body)[0]);
}

export async function getArtist(id: string): Promise<Artist | null> {
  const body = await api<Envelope<ApiUser>>(`/v1/users/${encodeURIComponent(id)}`, 60_000);
  return toArtist(body.data);
}

export async function getArtistTracks(id: string, limit = 20): Promise<Track[]> {
  const body = await api<Envelope<ApiTrack[]>>(
    `/v1/users/${encodeURIComponent(id)}/tracks?limit=${limit}&sort=plays`,
  );
  return list(body).map(toTrack).filter((t): t is Track => Boolean(t));
}

export async function getArtistAlbums(id: string, limit = 12): Promise<Playlist[]> {
  const body = await api<Envelope<ApiPlaylist[]>>(`/v1/users/${encodeURIComponent(id)}/albums?limit=${limit}`);
  return list(body).map(toPlaylist).filter((p): p is Playlist => Boolean(p));
}
