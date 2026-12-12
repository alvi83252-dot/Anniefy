import type { Track } from '../../types';
import type { ProviderStatus } from './types';
import { getJson } from './http';
import { readCredit } from '../youtube';
import { apiCandidates } from '../apiBase';

/**
 * YouTube Music is the largest catalogue of official uploads available without
 * a licence: mainstream songs, in the rights holder's own upload, playable in
 * full inside YouTube's official player. Its search is the InnerTube endpoint
 * the YouTube Music web app uses — no key, no OAuth and no per-search quota —
 * which a browser cannot call directly (no CORS, POST only), so every request
 * goes through `api/ytmusic.ts`.
 *
 * Nothing here downloads or extracts audio: a result is a video id, and the
 * player asks YouTube to serve it.
 */

const PROXY =
  (import.meta.env.VITE_YTMUSIC_PROXY_URL as string | undefined)?.trim() || '/api/ytmusic';

/** A missing function is a host limitation, not a network blip. */
let down = false;

export function ytmusicStatus(): ProviderStatus {
  return down ? 'needs-backend' : 'live';
}

/** False once an answer showed this host has no Music function to call. */
export function ytmusicAvailable(): boolean {
  return !down;
}

/** One row of the function's answer, already reduced to what a track needs. */
export interface YtSong {
  videoId: string;
  title: string;
  artist?: string | null;
  album?: string | null;
  durationMs?: number;
  art?: string | null;
}

interface YtAnswer {
  songs?: YtSong[];
}

/**
 * Upload titles sometimes carry the credit ("Artist - Song"), so the same
 * reader YouTube's Data API results use is applied here: the artist is taken
 * from the title when it is there, otherwise from the channel, and a remix or
 * live take keeps the words that identify it as a different recording.
 */
export function toTrack(song: YtSong | null | undefined): Track | null {
  const videoId = song?.videoId;
  if (!videoId || !/^[A-Za-z0-9_-]{6,}$/.test(videoId)) return null;
  const rawTitle = (song.title ?? '').trim();
  if (!rawTitle) return null;

  const credit = readCredit(rawTitle, song.artist?.trim() ?? '');
  const page = `https://music.youtube.com/watch?v=${videoId}`;

  return {
    id: `ytmusic:${videoId}`,
    source: 'ytmusic',
    sourceId: videoId,
    title: credit.title,
    artist: credit.artist,
    artistId: null,
    album: song.album?.trim() || null,
    albumId: null,
    art: song.art?.trim() || null,
    durationMs: Math.max(0, Math.round(song.durationMs ?? 0)),
    genre: null,
    mood: null,
    year: null,
    license: 'YouTube Music · full song in YouTube’s official player',
    attribution: song.artist?.trim() || credit.artist,
    permalink: page,
    // The standard watch page is where the embedded player and its open link go.
    externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    audioUrl: null,
    playable: false,
    streamKind: 'external',
    popularity: null,
  };
}

/** True when the answer says the deployment has no function to call. */
function missingServer(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /responded (404|501)\b|not valid JSON|Unexpected token|Unexpected end of JSON/i.test(message);
}

export async function search(query: string, limit = 20, signal?: AbortSignal): Promise<Track[]> {
  const term = query.trim();
  if (!term) return [];

  const size = Math.min(30, Math.max(4, limit));
  // This host's function first; a static host (GitHub Pages) and the Android
  // shell have none, so the public deployment answers instead.
  const endpoints = [PROXY, ...apiCandidates('/api/ytmusic')].filter(
    (value, index, all) => all.indexOf(value) === index,
  );

  let lastError: unknown = null;
  for (const endpoint of endpoints) {
    try {
      const body = await getJson<YtAnswer>(
        `${endpoint}?q=${encodeURIComponent(term)}&limit=${size}`,
        { ttlMs: 10 * 60_000, timeoutMs: 9_000, retries: 0, signal },
      );
      down = false;
      const songs = Array.isArray(body.songs) ? body.songs : [];
      return songs
        .map((song) => toTrack(song))
        .filter((track): track is Track => Boolean(track))
        .slice(0, size);
    } catch (error) {
      lastError = error;
      // A missing function is worth another host; a timeout is not.
      if (!missingServer(error)) break;
    }
  }

  // Every host is out, so the source rests instead of failing each search.
  down = true;
  throw lastError instanceof Error ? lastError : new Error('YouTube Music could not be reached.');
}
