import type { Track } from '../../types';
import { getJson } from './http';
import { licenceLabel } from './archive';

/**
 * Jamendo, through the Openverse audio index.
 *
 * Jamendo's own API needs a `client_id`, sends no CORS header, and has no
 * JSONP mode, so a static browser app cannot query it directly. Openverse
 * (openverse.org, run by WordPress) indexes Jamendo's Creative Commons
 * catalogue and answers with `Access-Control-Allow-Origin: *` and no key, so
 * the tracks stay Jamendo tracks while the search stays browser-legal.
 *
 * Verified 2026-12-05:
 *  - Openverse returns Jamendo tracks with their real duration and licence.
 *  - The `url` it supplies is Jamendo's own full-length MP3: a range request
 *    answered `206 Partial Content`, `audio/mpeg`, with the whole file size
 *    (`1753083` bytes for a 72-second track), not a 30-second clip.
 *
 * Freesound is deliberately excluded: Openverse indexes its *previews*, and a
 * preview must never be offered as a full song.
 */

const API = 'https://api.openverse.org/v1/audio';
const BLOCKED_PROVIDERS = new Set(['freesound']);
const PLAYABLE_TYPES = /^(mp3|mp32|ogg|oga|m4a|aac)$/i;

interface OpenverseAudio {
  id?: string;
  title?: string;
  creator?: string;
  duration?: number;
  url?: string;
  thumbnail?: string;
  license?: string;
  license_version?: string;
  license_url?: string;
  provider?: string;
  source?: string;
  genres?: string[] | null;
  foreign_landing_url?: string;
  detail_url?: string;
  attribution?: string;
  filetype?: string;
  category?: string | null;
}

interface OpenverseResponse {
  result_count?: number;
  results?: OpenverseAudio[];
}

export interface JamendoSearchOptions {
  limit?: number;
  page?: number;
  signal?: AbortSignal;
}

/** A preview-looking URL is never accepted as a full stream. */
function looksLikePreview(url: string): boolean {
  return /\/previews?\//i.test(url) || /preview/i.test(url);
}

export function toTrack(input: OpenverseAudio | null | undefined): Track | null {
  if (!input?.id || !input.title || !input.url) return null;
  const provider = (input.provider ?? input.source ?? '').toLowerCase();
  if (BLOCKED_PROVIDERS.has(provider)) return null;
  if (looksLikePreview(input.url)) return null;
  if (input.filetype && !PLAYABLE_TYPES.test(input.filetype)) return null;
  if (input.category && input.category !== 'music') return null;

  const durationMs = Math.max(0, Math.round(Number(input.duration ?? 0)));
  if (durationMs > 0 && durationMs < 20_000) return null;

  const page = input.foreign_landing_url ?? input.detail_url ?? null;
  return {
    id: `jamendo:${input.id}`,
    source: 'jamendo',
    sourceId: input.id,
    title: input.title.trim(),
    artist: input.creator?.trim() || 'Independent artist',
    artistId: null,
    album: null,
    albumId: null,
    art: input.thumbnail ?? null,
    durationMs,
    genre: input.genres?.[0] ?? null,
    mood: null,
    year: null,
    license: `Jamendo · ${licenceLabel(input.license_url)}`,
    attribution: input.attribution ?? input.creator ?? null,
    permalink: page,
    externalUrl: page,
    audioUrl: input.url,
    playable: Boolean(input.url),
    // A known running length comes from the track's own metadata. Without one
    // the entry is labelled a preview rather than claiming a full song.
    streamKind: durationMs > 0 ? 'full' : 'preview',
    popularity: null,
  };
}

export async function search(
  query: string,
  options: JamendoSearchOptions = {},
): Promise<{ tracks: Track[]; total: number | null }> {
  const term = query.trim();
  if (!term) return { tracks: [], total: null };
  const limit = Math.min(40, Math.max(1, options.limit ?? 20));
  const params = new URLSearchParams({
    q: term,
    page_size: String(limit),
    page: String(Math.max(1, options.page ?? 1)),
    category: 'music',
  });
  const body = await getJson<OpenverseResponse>(`${API}/?${params.toString()}`, {
    ttlMs: 10 * 60_000,
    timeoutMs: 10_000,
    minGapMs: 400,
    signal: options.signal,
  });
  const tracks = (body.results ?? []).map(toTrack).filter((track): track is Track => Boolean(track));
  return { tracks, total: typeof body.result_count === 'number' ? body.result_count : null };
}
