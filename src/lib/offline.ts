import { registerPlugin } from '@capacitor/core';
import type { Track } from '../types';
import { isAndroidApp } from './pwa';

/**
 * Songs saved on the device, so they keep playing with no connection.
 *
 * Only audio Anniefy is allowed to stream itself can be saved: an artist's
 * Audius upload, an Internet Archive or Jamendo recording. A song that lives in
 * YouTube's or Deezer's own catalogue only plays there, and copying its audio
 * out is exactly what this project does not do.
 *
 * In a browser the file is kept as a Blob in IndexedDB and played back through
 * an object URL. On Android it is written to app-private storage by the
 * `OfflineAudio` plugin and handed to Media3 as a `file://` URI, so the native
 * media session — notification, lock screen, Bluetooth skip — keeps working
 * with no network at all.
 */

export interface OfflineEntry {
  id: string;
  title: string;
  artist: string;
  bytes: number;
  savedAt: number;
  /** `file://` path on Android, object URL in a browser. */
  local: string;
}

/** What is written to IndexedDB: metadata plus either the Blob or the file path. */
interface StoredEntry {
  id: string;
  title: string;
  artist: string;
  mime: string | null;
  bytes: number;
  savedAt: number;
  blob?: Blob;
  path?: string;
}

interface OfflineAudioPlugin {
  save(options: { id: string; url: string }): Promise<{ path: string; bytes: number; contentType: string | null }>;
  remove(options: { id: string }): Promise<void>;
  clear(): Promise<void>;
  addListener(
    eventName: 'progress',
    listener: (event: { id: string; received: number; total: number }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const Plugin = registerPlugin<OfflineAudioPlugin>('OfflineAudio');
const DB_NAME = 'anniefy-offline';
const DB_VERSION = 1;
const STORE = 'audio';

/** Playable URL for a saved song, available synchronously once `loadOffline` ran. */
const localUrls = new Map<string, string>();
let opened: Promise<IDBDatabase> | null = null;

/**
 * A recording Anniefy serves itself can be saved. A platform-only row cannot:
 * its audio belongs to somebody else's player.
 */
export function canDownload(track: Track): boolean {
  return Boolean(track.playable && track.audioUrl);
}

/** File extension the player and Media3 use to pick the right extractor. */
export function audioExtension(contentType: string | null, url: string): string {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  const known: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/flac': 'flac',
    'audio/x-flac': 'flac',
    'audio/webm': 'webm',
  };
  if (known[type]) return known[type];

  const match = /\.([a-z0-9]{2,4})(?:\?|#|$)/i.exec(url);
  const ext = match?.[1]?.toLowerCase();
  if (!ext) return 'mp3';
  if (ext === 'oga') return 'ogg';
  return ['mp3', 'm4a', 'aac', 'ogg', 'wav', 'flac', 'webm'].includes(ext) ? ext : 'mp3';
}

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Downloads are not available in this browser.'));
  }
  if (!opened) {
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open the offline library.'));
    });
  }
  return opened;
}

function readAll(): Promise<StoredEntry[]> {
  return open().then(
    (db) =>
      new Promise<StoredEntry[]>((resolve, reject) => {
        const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
        request.onsuccess = () => resolve((request.result ?? []) as StoredEntry[]);
        request.onerror = () => reject(request.error ?? new Error('Could not read the offline library.'));
      }),
  );
}

function write(record: StoredEntry): Promise<void> {
  return open().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const request = db.transaction(STORE, 'readwrite').objectStore(STORE).put(record);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error('Could not save the download.'));
      }),
  );
}

function drop(id: string): Promise<void> {
  return open().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const request = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error('Could not remove the download.'));
      }),
  );
}

function dropAll(): Promise<void> {
  return open().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const request = db.transaction(STORE, 'readwrite').objectStore(STORE).clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error('Could not clear the downloads.'));
      }),
  );
}

function toEntry(record: StoredEntry, local: string): OfflineEntry {
  return {
    id: record.id,
    title: record.title,
    artist: record.artist,
    bytes: record.bytes,
    savedAt: record.savedAt,
    local,
  };
}

/**
 * Reads the library once at boot: every saved song gets its playback URL back,
 * so playing it later needs no lookup and no network.
 */
export async function loadOffline(): Promise<OfflineEntry[]> {
  let records: StoredEntry[];
  try {
    records = await readAll();
  } catch {
    return [];
  }

  const entries: OfflineEntry[] = [];
  for (const record of records) {
    let local = record.path ?? localUrls.get(record.id) ?? null;
    if (!local && record.blob && typeof URL !== 'undefined') {
      local = URL.createObjectURL(record.blob);
      localUrls.set(record.id, local);
    }
    if (!local) continue;
    entries.push(toEntry(record, local));
  }
  return entries.sort((a, b) => b.savedAt - a.savedAt);
}

/** The saved copy's URL, or null when the song was never downloaded. */
export function offlineUrl(id: string): string | null {
  return localUrls.get(id) ?? null;
}

/**
 * Saves one song and reports progress as a 0–1 fraction. Resolves only when the
 * whole file is on the device, so a half-written download is never offered as
 * playable.
 */
export async function saveOffline(
  track: Track,
  onProgress?: (fraction: number) => void,
): Promise<OfflineEntry> {
  if (!canDownload(track)) {
    throw new Error('That recording only plays in the platform that owns it, so it cannot be saved.');
  }
  const url = track.audioUrl as string;
  return isAndroidApp() ? saveNative(track, url, onProgress) : saveWeb(track, url, onProgress);
}

async function saveNative(
  track: Track,
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<OfflineEntry> {
  let listener: { remove: () => Promise<void> } | null = null;
  try {
    if (onProgress) {
      listener = await Plugin.addListener('progress', (event) => {
        if (event.id !== track.id || !event.total) return;
        onProgress(Math.min(0.99, event.received / event.total));
      });
    }

    const saved = await Plugin.save({ id: track.id, url });
    const record: StoredEntry = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      mime: saved.contentType ?? null,
      bytes: saved.bytes,
      savedAt: Date.now(),
      path: saved.path,
    };
    await write(record);
    localUrls.set(track.id, saved.path);
    onProgress?.(1);
    return toEntry(record, saved.path);
  } finally {
    await listener?.remove().catch(() => undefined);
  }
}

async function saveWeb(
  track: Track,
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<OfflineEntry> {
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`The source refused the download (${response.status}).`);

  const mime = response.headers.get('content-type') ?? 'audio/mpeg';
  const total = Number(response.headers.get('content-length') ?? 0);

  let blob: Blob;
  if (response.body && total > 0) {
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value as unknown as BlobPart);
        received += value.length;
        onProgress?.(Math.min(0.99, received / total));
      }
    }
    blob = new Blob(chunks, { type: mime });
  } else {
    blob = await response.blob();
  }
  if (blob.size === 0) throw new Error('The source returned no audio.');

  const local = URL.createObjectURL(blob);
  const record: StoredEntry = {
    id: track.id,
    title: track.title,
    artist: track.artist,
    mime,
    bytes: blob.size,
    savedAt: Date.now(),
    blob,
  };
  try {
    await write(record);
  } catch (error) {
    URL.revokeObjectURL(local);
    throw error;
  }
  localUrls.set(track.id, local);
  onProgress?.(1);
  return toEntry(record, local);
}

export async function removeOffline(id: string): Promise<void> {
  const local = localUrls.get(id);
  if (local?.startsWith('blob:')) URL.revokeObjectURL(local);
  localUrls.delete(id);
  if (isAndroidApp()) await Plugin.remove({ id }).catch(() => undefined);
  await drop(id).catch(() => undefined);
}

export async function clearOffline(): Promise<void> {
  for (const local of localUrls.values()) {
    if (local.startsWith('blob:')) URL.revokeObjectURL(local);
  }
  localUrls.clear();
  if (isAndroidApp()) await Plugin.clear().catch(() => undefined);
  await dropAll().catch(() => undefined);
}
