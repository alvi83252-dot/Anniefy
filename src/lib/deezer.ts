import type { Playlist, Track } from '../types';

/**
 * Deezer's public catalogue is the "any song in the world" half of search:
 * mainstream releases that independent artists never uploaded to Audius.
 *
 *  - The API sends no CORS header, so requests go through its documented
 *    `output=jsonp` mode (a temporary callback script) instead of fetch.
 *  - Its terms do not allow handing out full audio files, so a Deezer result
 *    has no stream of its own: pressing play first looks for the same
 *    recording as a full independent upload (`fullAudioFor`), then hands it to
 *    Deezer's own player, which serves the whole song to Deezer listeners but
 *    only 30 seconds to signed-out visitors.
 *  - Every result carries a `rank`, Deezer's popularity score. It is the only
 *    relevance signal available, and it keeps covers below the real song.
 */

const API = 'https://api.deezer.com';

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
  const page = input.link ?? `https://www.deezer.com/track/${input.id}`;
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
    // The real running time, so a Deezer song is not shown as a 30s clip.
    durationMs: Math.max(0, Math.round((input.duration ?? 0) * 1000)),
    genre: null,
    mood: null,
    year: (input.release_date ?? '').slice(0, 4) || null,
    license: 'Deezer · 30-second preview until you sign in',
    attribution: input.artist?.name ?? null,
    permalink: page,
    externalUrl: page,
    // Deezer does not license third-party streaming, so there is no direct
    // audio URL: the song plays in Deezer's own player instead.
    audioUrl: null,
    playable: false,
    // Deezer's player gives signed-out listeners 30 seconds and the whole song
    // once they sign in; Anniefy looks for a full upload before using it.
    streamKind: 'external',
    popularity: rank,
  };
}

/** Searches the mainstream catalogue; Deezer returns the most popular first. */
export async function searchTracks(query: string, limit = 100): Promise<Track[]> {
  const term = query.trim();
  if (!term) return [];
  const size = Math.min(100, Math.max(1, limit));
  const body = await jsonp<DeezerSearchResponse>(
    `/search?q=${encodeURIComponent(term)}&limit=${size}`,
  );
  return (body.data ?? []).map(toTrack).filter((track): track is Track => Boolean(track));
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
    description: `${artist} · ${tracks.length} songs from Deezer. Each one plays in full inside Deezer’s own player once you sign in there.`,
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
