import type { Track } from '../../types';
import type { ProviderStatus } from './types';
import { getJson, mapLimit } from './http';

/**
 * Audiometa is a music *data* catalogue, not a streaming service: ~9.6M tracks
 * with BPM, key, ISRC, artwork, play counts across Spotify/YouTube/SoundCloud
 * and links to the platforms that do hold the audio. It returns no playable
 * file, so a result here is a song that opens in the platform that owns it —
 * exactly like a Deezer or Spotify import — and Anniefy looks for a full
 * independent upload of it before settling for that platform's player.
 *
 * Its key is a secret, so every call goes through `api/audiometa.ts` on the
 * server. On a purely static host there is no function and the provider reports
 * itself unavailable instead of failing every search.
 */

const PROXY =
  (import.meta.env.VITE_AUDIOMETA_PROXY_URL as string | undefined)?.trim() ||
  (import.meta.env.VITE_AUDIOMETA_PROXY as string | undefined)?.trim() ||
  '/api/audiometa';

/** A refusal here is not a network blip: the host has no key or no function. */
let down = false;

export function audiometaStatus(): ProviderStatus {
  return down ? 'needs-backend' : 'live';
}

export interface AmArtist {
  id?: string;
  name?: string;
}

export interface AmImage {
  url?: string;
}

export interface AmTrack {
  id?: string;
  name?: string;
  duration_ms?: number;
  popularity?: number;
  artists?: AmArtist[];
  album?: { name?: string; release_date?: string; images?: AmImage[] };
  images?: AmImage[];
  external_urls?: Record<string, string>;
  external_ids?: { isrc?: string };
  preview_url?: string | null;
}

interface AmSearch {
  tracks?: { items?: AmTrack[]; total?: number };
}

async function call<T>(params: Record<string, string | number>, ttlMs: number): Promise<T> {
  const query = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]) as [string, string][],
  );
  return getJson<T>(`${PROXY}?${query.toString()}`, {
    ttlMs,
    timeoutMs: 9_000,
    retries: 0,
    // 100 requests a minute per key, shared by every listener on the deployment.
    minGapMs: 90,
  });
}

function spotifyTrackId(link: string | undefined): string | null {
  const match = link?.match(/open\.spotify\.com\/(?:intl-[a-z-]+[/])?track\/([A-Za-z0-9]{22})/);
  return match ? match[1] : null;
}

/**
 * One Audiometa record as an app track. The Spotify link is the important part:
 * with it the song can be matched to a full open upload of the same recording
 * and played by Anniefy, and it deduplicates against a Spotify or Deezer copy
 * of the same recording.
 */
export function toTrack(input: AmTrack | null | undefined): Track | null {
  if (!input?.id || !input.name) return null;
  const title = input.name.trim();
  if (!title) return null;

  const artists = (input.artists ?? []).map((artist) => artist.name?.trim()).filter(Boolean) as string[];
  const artist = artists.join(', ') || 'Unknown artist';
  const spotify = spotifyTrackId(input.external_urls?.spotify);
  const page = spotify ? `https://open.spotify.com/track/${spotify}` : null;
  const art = input.album?.images?.[0]?.url ?? input.images?.[0]?.url ?? null;
  const popularity =
    typeof input.popularity === 'number'
      ? Math.min(1, Math.max(0, input.popularity / 100))
      : null;

  return {
    id: spotify ? `spotify:${spotify}` : `audiometa:${input.id}`,
    source: spotify ? 'spotify' : 'audiometa',
    sourceId: spotify ?? input.id,
    title,
    artist,
    artistId: null,
    album: input.album?.name?.trim() ?? null,
    albumId: null,
    art,
    durationMs: Math.max(0, Math.round(input.duration_ms ?? 0)),
    genre: null,
    mood: null,
    year: (input.album?.release_date ?? '').slice(0, 4) || null,
    license: spotify ? 'Metadata from Audiometa · matched to an open upload on play' : 'Metadata from Audiometa',
    attribution: artist,
    permalink: page,
    externalUrl: page,
    audioUrl: null,
    playable: false,
    streamKind: 'external',
    popularity,
  };
}

/**
 * Search results carry no artwork and no platform link, so the top hits are
 * read in full. A row without a cover, and with nothing to play, is worse than
 * no row at all.
 */
export async function search(query: string, limit = 12): Promise<Track[]> {
  const term = query.trim();
  if (!term) return [];

  const size = Math.min(20, Math.max(4, limit));
  try {
    const body = await call<AmSearch>({ path: '/search', q: term, type: 'track', limit: size }, 5 * 60_000);
    const items = (body.tracks?.items ?? []).filter((item) => item.id && item.name).slice(0, size);
    const detailed = await mapLimit(items, 4, async (item) => {
      try {
        return await call<AmTrack>({ path: `/tracks/${item.id}` }, 30 * 60_000);
      } catch {
        // The list record is still a usable song; it just has no cover yet.
        return item;
      }
    });
    down = false;
    return detailed
      .map((item) => toTrack(item))
      .filter((track): track is Track => Boolean(track));
  } catch (error) {
    down = true;
    throw error;
  }
}
