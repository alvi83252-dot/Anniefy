import type { Playlist, Track } from '../types';

/**
 * Deezer's public catalogue is the "any song in the world" half of search:
 * mainstream releases that independent artists never uploaded to Audius.
 *
 *  - The API sends no CORS header, so requests go through its documented
 *    `output=jsonp` mode (a temporary callback script) instead of fetch.
 *  - Playback is a 30-second MP3 preview, which every browser can decode, so
 *    these results are labelled as previews and queue/jam like any track.
 *  - Every result carries a `rank`, Deezer's popularity score. It is the only
 *    relevance signal available, and it keeps covers below the real song.
 */

const API = 'https://api.deezer.com';

/** Deezer previews are 30 seconds; the audio element corrects this on load. */
export const PREVIEW_MS = 30_000;

interface DeezerArtist {
  id?: number;
  name?: string;
}

interface DeezerAlbum {
  id?: number;
  title?: string;
  cover_medium?: string;
  cover_big?: string;
  cover_xl?: string;
}

export interface DeezerTrack {
  id?: number;
  readable?: boolean;
  title?: string;
  duration?: number;
  rank?: number;
  preview?: string;
  link?: string;
  release_date?: string;
  artist?: DeezerArtist;
  album?: DeezerAlbum;
}

interface DeezerSearchResponse {
  data?: DeezerTrack[];
  total?: number;
}

interface DeezerAlbumResponse {
  id?: number;
  title?: string;
  link?: string;
  cover_medium?: string;
  cover_big?: string;
  cover_xl?: string;
  artist?: DeezerArtist;
  nb_tracks?: number;
  tracks?: { data?: DeezerTrack[] };
}

const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 10 * 60_000;
let sequence = 0;

/**
 * Runs one API call through a callback script. Deezer answers `cb({…})`, so the
 * body lands in a global function that we remove as soon as it fires.
 */
function jsonp<T>(path: string, ttl = TTL): Promise<T> {
  const hit = cache.get(path);
  if (ttl > 0 && hit && Date.now() - hit.at < ttl) return Promise.resolve(hit.value as T);

  return new Promise<T>((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('Deezer needs a browser'));
      return;
    }
    const callback = `anniefyDeezer${(sequence += 1)}`;
    const script = document.createElement('script');
    let timer = 0;

    const done = (error?: Error, value?: T) => {
      window.clearTimeout(timer);
      script.remove();
      delete (window as unknown as Record<string, unknown>)[callback];
      if (error) reject(error);
      else resolve(value as T);
    };

    timer = window.setTimeout(() => done(new Error('Deezer timed out')), 12_000);
    (window as unknown as Record<string, unknown>)[callback] = (body: T) => {
      if (ttl > 0) cache.set(path, { at: Date.now(), value: body });
      done(undefined, body);
    };
    script.onerror = () => done(new Error('Deezer could not be reached'));
    script.src = `${API}${path}${path.includes('?') ? '&' : '?'}output=jsonp&callback=${callback}`;
    document.head.appendChild(script);
  });
}

export function toTrack(input: DeezerTrack | undefined | null): Track | null {
  if (!input?.id || !input.title || input.readable === false) return null;
  const preview = input.preview ?? null;
  const page = input.link ?? null;
  const rank = typeof input.rank === 'number' ? Math.min(1, Math.max(0, input.rank / 1_000_000)) : null;
  return {
    id: `deezer:${input.id}`,
    source: 'deezer',
    sourceId: String(input.id),
    title: input.title.trim(),
    artist: (input.artist?.name ?? 'Unknown artist').trim(),
    artistId: null,
    album: input.album?.title?.trim() ?? null,
    albumId: input.album?.id ? `deezer:${input.album.id}` : null,
    art: input.album?.cover_xl ?? input.album?.cover_big ?? input.album?.cover_medium ?? null,
    durationMs: preview ? PREVIEW_MS : Math.round((input.duration ?? 0) * 1000),
    genre: null,
    mood: null,
    year: (input.release_date ?? '').slice(0, 4) || null,
    license: preview ? '30-second preview · Deezer' : 'Deezer · not streamable here',
    attribution: input.artist?.name ?? null,
    permalink: page,
    externalUrl: page,
    audioUrl: preview,
    playable: Boolean(preview),
    popularity: rank,
  };
}

/** Searches the mainstream catalogue; Deezer returns the most popular first. */
export async function searchTracks(query: string, limit = 50): Promise<Track[]> {
  const term = query.trim();
  if (!term) return [];
  const size = Math.min(100, Math.max(1, limit));
  const body = await jsonp<DeezerSearchResponse>(
    `/search?q=${encodeURIComponent(term)}&limit=${size}`,
  );
  return (body.data ?? []).map(toTrack).filter((track): track is Track => Boolean(track));
}

/**
 * Re-reads one track to get a fresh preview link. Deezer's preview URLs carry
 * a token that expires, so a track saved to a playlist months ago needs this
 * before it can play again.
 */
export async function freshTrack(id: string): Promise<Track | null> {
  if (!id.trim()) return null;
  const body = await jsonp<DeezerTrack>(`/track/${encodeURIComponent(id)}`, 0);
  return toTrack(body);
}

/** Resolves an album id into a release page with every track listed. */
export async function getAlbum(id: string): Promise<Playlist | null> {
  if (!id.trim()) return null;
  const album = await jsonp<DeezerAlbumResponse>(`/album/${encodeURIComponent(id)}`);
  const tracks = (album.tracks?.data ?? []).map(toTrack).filter((track): track is Track => Boolean(track));
  if (tracks.length === 0) return null;

  const artist = album.artist?.name ?? tracks[0].artist;
  return {
    id: `deezer:${id}`,
    name: album.title?.trim() || 'Album',
    description: `${artist} · ${tracks.length} songs from Deezer. Anniefy plays 30-second previews of these recordings; open the album for the full songs.`,
    cover: album.cover_xl ?? album.cover_big ?? album.cover_medium ?? tracks.find((track) => track.art)?.art ?? null,
    tracks,
    isPublic: true,
    ownerId: null,
    kind: 'imported',
    provider: `Deezer · ${artist}`,
    externalUrl: album.link ?? `https://www.deezer.com/album/${id}`,
    createdAt: 0,
    updatedAt: 0,
  };
}
