import type { Playlist, Track } from '../../types';
import { getJson, mapLimit } from './http';

/**
 * Internet Archive (archive.org).
 *
 * A public, non-profit library. Its audio collections include the netlabel
 * catalogue (independent labels releasing under Creative Commons), the Live
 * Music Archive (concert recordings the bands allow to be shared), the 78rpm
 * public-domain collection and community uploads.
 *
 * Verified in a browser and with curl on 2026-12-05:
 *  - `advancedsearch.php` answers with `Access-Control-Allow-Origin: *`.
 *  - `/metadata/{id}` lists every file with its format and running length.
 *  - `/download/{id}/{file}` serves the whole MP3 with `Accept-Ranges: bytes`,
 *    `206 Partial Content` and CORS, so seeking works across the full track.
 *
 * Nothing is copied or proxied: the browser streams directly from archive.org.
 */

const SEARCH = 'https://archive.org/advancedsearch.php';
const METADATA = 'https://archive.org/metadata';
const DOWNLOAD = 'https://archive.org/download';
const THUMB = 'https://archive.org/services/img';
const DETAILS = 'https://archive.org/details';

/** Collections whose audio is free to listen to and share. */
const COLLECTIONS = 'netlabels OR audio_music OR etree OR opensource_audio OR 78rpm';
const FIELDS = ['identifier', 'title', 'creator', 'year', 'date', 'licenseurl', 'downloads', 'subject'];

export interface ArchiveDoc {
  identifier: string;
  title?: string | string[];
  creator?: string | string[];
  year?: string | number;
  date?: string;
  licenseurl?: string;
  downloads?: number;
  subject?: string | string[];
}

interface ArchiveSearchResponse {
  response?: { numFound?: number; docs?: ArchiveDoc[] };
}

export interface ArchiveFile {
  name?: string;
  title?: string;
  length?: string;
  format?: string;
  track?: string | number;
  size?: string;
}

export interface ArchiveItem {
  metadata?: Record<string, unknown>;
  files?: ArchiveFile[];
  is_dark?: boolean;
}

export interface ArchiveSearchOptions {
  limit?: number;
  page?: number;
  signal?: AbortSignal;
}

const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus)$/i;

function asText(value: unknown): string | null {
  if (typeof value === 'string') {
    const clean = value.trim();
    return clean.length > 0 ? clean : null;
  }
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const text = asText(entry);
      if (text) return text;
    }
  }
  return null;
}

function asList(value: unknown): string[] {
  if (typeof value === 'string') {
    return value
      .split(/[;,]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) return value.flatMap(asList);
  return [];
}

/**
 * Turns a listener's words into an archive.org query. Lucene's control
 * characters are stripped so a title with brackets or a colon cannot break the
 * request, and the collections are fixed so results stay listenable.
 */
export function archiveQuery(term: string): string {
  const cleaned = term
    .replace(/[\\:"()[\]{}^~!]/g, ' ')
    .replace(/[+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return `(${cleaned}) AND mediatype:(audio) AND collection:(${COLLECTIONS}) AND NOT collection:(podcasts OR inlibrary)`;
}

/** archive.org stores lengths as `514.32`, sometimes as `8:34` or `1:02:03`. */
export function parseLength(value?: string | null): number {
  if (!value) return 0;
  const text = String(value).trim();
  if (!text) return 0;
  if (text.includes(':')) {
    const parts = text.split(':').map(Number);
    if (parts.length <= 3 && parts.every((part) => Number.isFinite(part))) {
      const seconds = parts.reduce((total, part) => total * 60 + part, 0);
      return Math.round(seconds * 1000);
    }
    return 0;
  }
  const seconds = Number(text);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0;
}

function extensionScore(name: string): number {
  if (/\.mp3$/i.test(name)) return 3;
  if (/\.(m4a|aac)$/i.test(name)) return 2;
  return 1;
}

function trackNumber(file: ArchiveFile): number {
  const value = Number(file.track);
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '').split('/').pop()?.toLowerCase() ?? name.toLowerCase();
}

/**
 * Archive items usually hold one original (often FLAC) and several browser
 * derivatives for the same song. Only browser-playable formats are kept, the
 * best copy of each song wins, and the release order is preserved.
 */
export function pickAudioFiles(files: readonly ArchiveFile[]): ArchiveFile[] {
  const candidates = files.filter((file) => {
    const name = file.name ?? '';
    if (!AUDIO_FILE.test(name)) return false;
    if (file.format && /flac|wav|aiff|shorten|zip/i.test(file.format) && !/mp3|ogg|m4a/i.test(file.format)) {
      return false;
    }
    return true;
  });

  const best = new Map<string, ArchiveFile>();
  for (const file of candidates) {
    const name = file.name as string;
    const key = baseName(name);
    const existing = best.get(key);
    if (!existing || extensionScore(name) > extensionScore(existing.name ?? '')) best.set(key, file);
  }

  return [...best.values()].sort(
    (a, b) => trackNumber(a) - trackNumber(b) || (a.name ?? '').localeCompare(b.name ?? ''),
  );
}

/** A Creative Commons URL in words a listener can read. */
export function licenceLabel(url?: string | null): string {
  if (!url) return 'Open licence · see the item page';
  const lower = url.toLowerCase();
  if (lower.includes('publicdomain/zero')) return 'CC0 public domain';
  if (lower.includes('/publicdomain/')) return 'Public domain';
  const match = lower.match(/licenses\/([a-z-]+)\/([\d.]+)/);
  if (match) return `CC ${match[1].toUpperCase()} ${match[2]}`;
  return 'Open licence · see the item page';
}

function titleFromFile(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').split('/').pop() ?? name;
  const clean = base
    .replace(/^[\d_\-\s]+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || base;
}

export function archiveDownloadUrl(identifier: string, name: string): string {
  const path = name.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${DOWNLOAD}/${encodeURIComponent(identifier)}/${path}`;
}

/**
 * Maps one archive item into playable tracks. Anything the Archive flags as
 * restricted (lending-library items) is skipped rather than half-offered.
 */
export function archiveTracks(doc: ArchiveDoc, item: ArchiveItem | null, limit = 8): Track[] {
  if (!item) return [];
  const meta = item.metadata ?? {};
  const identifier = asText(meta.identifier) ?? doc.identifier;
  if (!identifier) return [];
  if (item.is_dark === true) return [];
  if ((asText(meta['access-restricted-item']) ?? '').toLowerCase() === 'true') return [];

  const licenceUrl = asText(meta.licenseurl) ?? asText(doc.licenseurl);
  const album = asText(meta.title) ?? asText(doc.title) ?? identifier;
  const creator = asText(meta.creator) ?? asText(doc.creator) ?? 'Internet Archive collection';
  const released = asText(meta.date) ?? asText(meta.year) ?? asText(doc.year) ?? asText(doc.date) ?? '';
  const year = /^\d{4}/.test(released) ? released.slice(0, 4) : null;
  const genre = asList(meta.subject)[0] ?? asList(doc.subject)[0] ?? null;
  const downloads = Number(doc.downloads ?? 0);
  const popularity =
    Number.isFinite(downloads) && downloads > 0 ? Math.min(1, Math.log10(downloads + 1) / 7) : null;

  const art = `${THUMB}/${encodeURIComponent(identifier)}`;
  const details = `${DETAILS}/${encodeURIComponent(identifier)}`;
  const files = pickAudioFiles(item.files ?? []).slice(0, Math.max(1, limit));

  const tracks: Track[] = [];
  for (const file of files) {
    const name = file.name;
    if (!name) continue;
    const durationMs = parseLength(file.length);
    // Station idents, test tones and one-second fragments are not songs.
    if (durationMs > 0 && durationMs < 20_000) continue;
    const title = asText(file.title) ?? titleFromFile(name);
    tracks.push({
      id: `archive:${identifier}:${name}`,
      source: 'archive',
      sourceId: `${identifier}/${name}`,
      title,
      artist: creator,
      artistId: null,
      album,
      albumId: `archive:${identifier}`,
      art,
      durationMs,
      genre,
      mood: null,
      year,
      license: `Internet Archive · ${licenceLabel(licenceUrl)}`,
      attribution: `${creator} · ${licenceUrl ?? details}`,
      permalink: details,
      externalUrl: details,
      audioUrl: archiveDownloadUrl(identifier, name),
      playable: true,
      streamKind: 'full',
      popularity,
    });
  }
  return tracks;
}

async function loadItem(identifier: string | undefined, signal?: AbortSignal): Promise<ArchiveItem | null> {
  if (!identifier) return null;
  try {
    return await getJson<ArchiveItem>(`${METADATA}/${encodeURIComponent(identifier)}`, {
      ttlMs: 30 * 60_000,
      timeoutMs: 10_000,
      minGapMs: 120,
      signal,
    });
  } catch {
    return null;
  }
}

function searchUrl(query: string, page: number, rows: number, byDownloads: boolean): string {
  const params = new URLSearchParams({
    q: query,
    rows: String(rows),
    page: String(page),
    output: 'json',
  });
  for (const field of FIELDS) params.append('fl[]', field);
  if (byDownloads) params.append('sort[]', 'downloads desc');
  return `${SEARCH}?${params.toString()}`;
}

async function collect(
  query: string,
  options: ArchiveSearchOptions,
  perItem: number,
  byDownloads: boolean,
): Promise<{ tracks: Track[]; total: number | null }> {
  const limit = Math.min(40, Math.max(1, options.limit ?? 20));
  const rows = Math.min(24, Math.max(4, Math.ceil(limit / Math.max(1, perItem - 1))));
  const body = await getJson<ArchiveSearchResponse>(searchUrl(query, options.page ?? 1, rows, byDownloads), {
    ttlMs: 5 * 60_000,
    timeoutMs: 9000,
    minGapMs: 120,
    signal: options.signal,
  });

  const docs = body.response?.docs ?? [];
  const items = await mapLimit(docs, 4, (doc) => loadItem(doc.identifier, options.signal));
  const tracks = docs.flatMap((doc, index) => archiveTracks(doc, items[index], perItem));
  return { tracks: tracks.slice(0, limit), total: body.response?.numFound ?? null };
}

/** Full-length search across the open audio collections. */
export async function search(
  query: string,
  options: ArchiveSearchOptions = {},
): Promise<{ tracks: Track[]; total: number | null }> {
  const term = archiveQuery(query);
  if (!term) return { tracks: [], total: null };
  return collect(term, options, 4, true);
}

/** Most-downloaded open recordings, used for the homepage shelf and warm-up. */
export async function browse(limit = 12): Promise<Track[]> {
  const query = `mediatype:(audio) AND collection:(netlabels OR audio_music) AND NOT collection:(podcasts OR inlibrary)`;
  const result = await collect(query, { limit }, 3, true);
  return result.tracks;
}

/** One archive item as an album/release page. */
export async function release(identifier: string): Promise<Playlist | null> {
  const id = identifier.replace(/^archive:/, '');
  if (!id) return null;
  const item = await loadItem(id);
  if (!item) return null;
  const tracks = archiveTracks({ identifier: id }, item, 60);
  if (tracks.length === 0) return null;
  const meta = item.metadata ?? {};
  const creator = asText(meta.creator) ?? 'Internet Archive';
  const title = asText(meta.title) ?? id;
  const licenceUrl = asText(meta.licenseurl);
  return {
    id: `archive:${id}`,
    name: title,
    description: `${creator} · ${tracks.length} tracks · ${licenceLabel(licenceUrl)} · streamed in full from archive.org.`,
    cover: `${THUMB}/${encodeURIComponent(id)}`,
    tracks,
    isPublic: true,
    ownerId: null,
    kind: 'imported',
    provider: `Internet Archive · ${creator}`,
    externalUrl: `${DETAILS}/${encodeURIComponent(id)}`,
    createdAt: 0,
    updatedAt: 0,
  };
}
