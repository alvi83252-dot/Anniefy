import type { Track } from '../../types';
import { getJson } from './http';

/**
 * Wikimedia Commons.
 *
 * The free media library behind Wikipedia. Its audio files are licensed
 * individually (CC BY, CC BY-SA, CC0 or public domain), and the MediaWiki API
 * answers with `origin=*` and CORS.
 *
 * Verified 2026-12-05:
 *  - the API returns each file's real duration, MIME type, licence and author;
 *  - `upload.wikimedia.org` served a range request with `206 Partial Content`,
 *    `Content-Type: application/ogg`, `Content-Range: bytes 0-1023/5236138`
 *    and `Access-Control-Allow-Origin: *` — the whole recording, seekable.
 *
 * MIDI and unsupported containers are filtered out; the browser can only play
 * Ogg, MP3, Opus, WAV and MP4-family audio.
 */

const API = 'https://commons.wikimedia.org/w/api.php';
// Commons reports Ogg audio as `application/ogg`, not `audio/ogg`.
const PLAYABLE_MIME = /^(audio|application)\/(ogg|x-ogg|opus|mpeg|mp3|wav|x-wav|mp4|aac|flac)/i;

interface ExtMetaValue {
  value?: string;
}

interface VideoInfo {
  url?: string;
  mime?: string;
  size?: number;
  duration?: number;
  descriptionurl?: string;
  extmetadata?: Record<string, ExtMetaValue>;
}

interface CommonsPage {
  title?: string;
  videoinfo?: VideoInfo[];
}

interface CommonsResponse {
  query?: { pages?: Record<string, CommonsPage> };
}

export interface CommonsSearchOptions {
  limit?: number;
  page?: number;
  signal?: AbortSignal;
}

/** MediaWiki returns HTML in credit fields; the UI needs plain text. */
export function plainText(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fileTitle(title: string): string {
  const withoutPrefix = title.replace(/^File:/i, '');
  return withoutPrefix.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
}

function meta(info: VideoInfo, key: string): string {
  return plainText(info.extmetadata?.[key]?.value);
}

/** Genre from Commons' own category scheme, when the file carries one. */
export function commonsGenre(categories: string): string | null {
  const match = categories.match(/Audio files of ([a-z0-9 ]+?) music/i);
  if (!match) return null;
  const genre = match[1].trim();
  return genre.charAt(0).toUpperCase() + genre.slice(1);
}

export function toTrack(page: CommonsPage | null | undefined): Track | null {
  const title = page?.title;
  const info = page?.videoinfo?.[0];
  if (!title || !info?.url) return null;
  if (!info.mime || !PLAYABLE_MIME.test(info.mime)) return null;

  const durationMs = Math.max(0, Math.round(Number(info.duration ?? 0) * 1000));
  if (durationMs > 0 && durationMs < 20_000) return null;

  const categories = meta(info, 'Categories');
  const licence = meta(info, 'LicenseShortName') || meta(info, 'UsageTerms') || 'Free licence';
  const artist = meta(info, 'Artist') || 'Wikimedia Commons contributor';
  const released = meta(info, 'DateTimeOriginal');
  const pageUrl = info.descriptionurl ?? null;

  return {
    id: `commons:${title}`,
    source: 'commons',
    sourceId: title,
    title: fileTitle(title) || title,
    artist,
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs,
    genre: commonsGenre(categories),
    mood: null,
    year: /^\d{4}/.test(released) ? released.slice(0, 4) : null,
    license: `Wikimedia Commons · ${licence}`,
    attribution: pageUrl ? `${artist} · ${pageUrl}` : artist,
    permalink: pageUrl,
    externalUrl: pageUrl,
    audioUrl: info.url,
    playable: true,
    streamKind: 'full',
    popularity: null,
  };
}

export async function search(
  query: string,
  options: CommonsSearchOptions = {},
): Promise<{ tracks: Track[]; total: number | null }> {
  const term = query.trim();
  if (!term) return { tracks: [], total: null };

  const limit = Math.min(40, Math.max(1, options.limit ?? 20));
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrsearch: `${term} filetype:audio`,
    gsrnamespace: '6',
    gsrlimit: String(limit),
    prop: 'videoinfo',
    viprop: 'url|size|mime|extmetadata',
  });
  if ((options.page ?? 1) > 1) params.set('gsroffset', String((Math.max(1, options.page ?? 1) - 1) * limit));

  const body = await getJson<CommonsResponse>(`${API}?${params.toString()}`, {
    ttlMs: 10 * 60_000,
    timeoutMs: 10_000,
    minGapMs: 200,
    signal: options.signal,
    headers: { 'Accept-Language': 'en' },
  });

  const pages = Object.values(body.query?.pages ?? {});
  const tracks = pages
    .map(toTrack)
    .filter((track): track is Track => Boolean(track))
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));

  return { tracks: tracks.slice(0, limit), total: null };
}
