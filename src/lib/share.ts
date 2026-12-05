import type { Playlist, PlaylistKind, Source, Track } from '../types';

/**
 * Playlists live in this browser, so a link that only carried an id opened a
 * "not found" page on every other device. Share links now carry the playlist
 * itself: a compact snapshot, gzipped when the browser can, stored after the
 * `?d=` query key. Nothing is uploaded — the data travels inside the link.
 */

const VALUE_PREFIX = 'v1';
const MAX_TRACKS = 250;

/** Chromium/Safari/Firefox and Node all expose these now; fall back to JSON. */
const hasCompression = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

type CompactTrack = [string, string, string, string | null, number, string | null, string | null, 0 | 1];

interface CompactPlaylist {
  v: 1;
  n: string;
  d: string;
  c: string | null;
  k: PlaylistKind;
  p: string;
  t: CompactTrack[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalised + '='.repeat((4 - (normalised.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function splitId(id: string): { source: Source; sourceId: string } {
  const at = id.indexOf(':');
  if (at <= 0) return { source: 'local', sourceId: id };
  const source = id.slice(0, at);
  const known: Source[] = ['audius', 'deezer', 'archive', 'commons', 'jamendo', 'ccmixter', 'spotify'];
  return {
    source: known.includes(source as Source) ? (source as Source) : 'local',
    sourceId: id.slice(at + 1),
  };
}

function compactTrack(track: Track): CompactTrack {
  return [
    track.id,
    track.title,
    track.artist,
    track.art,
    Math.round(track.durationMs || 0),
    track.playable ? track.audioUrl : null,
    track.playable ? null : track.externalUrl,
    track.playable ? 1 : 0,
  ];
}

function expandTrack(entry: CompactTrack): Track {
  const [id, title, artist, art, durationMs, audioUrl, externalUrl, playable] = entry;
  const { source, sourceId } = splitId(id);
  return {
    id,
    source,
    sourceId,
    title,
    artist,
    artistId: null,
    album: null,
    albumId: null,
    art,
    durationMs,
    genre: null,
    mood: null,
    year: null,
    license: null,
    attribution: artist,
    permalink: externalUrl,
    externalUrl,
    audioUrl,
    playable: playable === 1 && Boolean(audioUrl),
    streamKind: playable === 1 && audioUrl ? 'full' : 'external',
  };
}

/** Encodes a playlist into a URL-safe value for `?d=`. */
export async function encodePlaylistShare(playlist: Playlist): Promise<string> {
  const payload: CompactPlaylist = {
    v: 1,
    n: playlist.name,
    d: playlist.description,
    c: playlist.cover,
    k: playlist.kind,
    p: playlist.provider,
    t: playlist.tracks.slice(0, MAX_TRACKS).map(compactTrack),
  };
  let bytes: Uint8Array<ArrayBufferLike> = new TextEncoder().encode(JSON.stringify(payload));
  let flag = VALUE_PREFIX;
  if (hasCompression) {
    try {
      bytes = await deflate(bytes);
      flag = `${VALUE_PREFIX}z`;
    } catch {
      flag = VALUE_PREFIX;
    }
  }
  return `${flag}.${bytesToBase64Url(bytes)}`;
}

/** Rebuilds a playlist from a share value; never throws on bad input. */
export async function decodePlaylistShare(value: string | null | undefined): Promise<Playlist | null> {
  if (!value || typeof value !== 'string') return null;
  const [flag, body] = value.split('.', 2);
  if (!body || (flag !== VALUE_PREFIX && flag !== `${VALUE_PREFIX}z`)) return null;
  try {
    let bytes: Uint8Array<ArrayBufferLike> = base64UrlToBytes(body);
    if (flag === `${VALUE_PREFIX}z`) bytes = await inflate(bytes);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as CompactPlaylist;
    if (parsed?.v !== 1 || !Array.isArray(parsed.t)) return null;
    const tracks = parsed.t.filter((entry): entry is CompactTrack => Array.isArray(entry) && entry.length >= 8).map(expandTrack);
    return {
      id: `shared:${body.slice(0, 24)}`,
      name: parsed.n || 'Shared playlist',
      description: parsed.d || '',
      cover: parsed.c ?? null,
      tracks,
      isPublic: true,
      ownerId: null,
      kind: parsed.k === 'imported' || parsed.k === 'audius' ? parsed.k : 'user',
      provider: parsed.p || 'Shared with you',
      externalUrl: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

/** The full link a friend can open on any device. */
export function playlistShareUrl(playlist: Playlist, value: string): string {
  const base = `${window.location.origin}${import.meta.env.BASE_URL}playlist/${playlist.id.replace(/:/g, '~')}`;
  return `${base}?d=${value}`;
}
