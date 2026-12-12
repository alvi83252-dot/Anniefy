import type { Playlist } from '../types';
import { apiCandidates } from './apiBase';
import {
  matchSpotifyTracks,
  parsePlaylistId,
  spotifyTrack,
  type ImportResult,
  type SpotifySong,
} from './spotify';

/**
 * A shared link is enough to import a playlist. Its public embed view carries
 * the whole track list — id, title, artist and running time — and the function
 * in `api/spotify.ts` reads that view for the browser, because the page itself
 * is HTML with no CORS header. Every song is then matched to its own YouTube
 * upload, which plays in full in YouTube's official player.
 *
 * On a static host with no function (GitHub Pages), the request comes back as
 * the app's own HTML instead of JSON. That is reported as "not available here"
 * rather than as a broken playlist, and the caller can still add the link's
 * public name and cover with no sign-in at all.
 */

export const SPOTIFY_LINK_PROVIDER = 'Spotify link · plays in Anniefy';

/**
 * A link with no track list, when this host cannot read one: Spotify's public
 * oEmbed endpoint answers without a token, so at least the real name and cover
 * are kept. Adding a link never fails on the network.
 */
export function linkedPlaylist(
  id: string,
  meta: { title?: string; cover?: string | null } = {},
  now = Date.now(),
): Playlist {
  const raw = (meta.title ?? '').trim().replace(/^Spotify Embed:\s*/i, '');
  return {
    id: `spotify:${id}`,
    name: raw || 'Spotify playlist',
    description:
      'Added from a shared Spotify link: its public name and cover only. Import it again on a host that reads playlists to load its songs and play them here.',
    cover: meta.cover ?? null,
    tracks: [],
    isPublic: false,
    ownerId: null,
    kind: 'imported',
    provider: SPOTIFY_LINK_PROVIDER,
    externalUrl: `https://open.spotify.com/playlist/${id}`,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Reads only public metadata (name and cover) from Spotify's CORS-enabled
 * oEmbed endpoint. A blocked or offline request still adds the playlist, so a
 * shared link never fails on the network.
 */
export async function resolveSpotifyLink(input: string): Promise<Playlist> {
  const id = parsePlaylistId(input);
  if (!id) throw new Error('Paste a full Spotify playlist link so Anniefy can find it.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = `https://open.spotify.com/oembed?url=${encodeURIComponent(
      `https://open.spotify.com/playlist/${id}`,
    )}&format=json`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return linkedPlaylist(id);
    const data = (await res.json()) as { title?: string; thumbnail_url?: string };
    return linkedPlaylist(id, { title: data.title, cover: data.thumbnail_url ?? null });
  } catch {
    return linkedPlaylist(id);
  } finally {
    clearTimeout(timer);
  }
}

export interface LinkPlaylistView {
  id: string;
  name: string;
  owner: string | null;
  cover: string | null;
  tracks: SpotifySong[];
  truncated: boolean;
}

/** The build can point at another deployment of the function. */
export function importEndpoint(): string {
  const configured = (import.meta.env.VITE_SPOTIFY_IMPORT_URL as string | undefined)?.trim();
  return configured && configured.length > 0 ? configured : '/api/spotify';
}

/** The deployment has no track-list function, so only the link can be added. */
export class LinkTracksUnavailable extends Error {
  constructor() {
    super(
      'This copy of Anniefy has no playlist reader deployed, so it can add the link and its cover only.',
    );
    this.name = 'LinkTracksUnavailable';
  }
}

interface Answer {
  name?: string;
  owner?: string | null;
  cover?: string | null;
  tracks?: SpotifySong[];
  truncated?: boolean;
  error?: string;
  hint?: string;
}

/**
 * Reads a public playlist's songs through the function. A non-JSON answer means
 * the host has no function; an error sentence from the function is passed on as
 * it is, because it already says whether the playlist is private or missing.
 */
export async function readLinkedPlaylist(
  input: string,
  signal?: AbortSignal,
): Promise<LinkPlaylistView> {
  const id = parsePlaylistId(input);
  if (!id) throw new Error('Paste a full Spotify playlist link so Anniefy can find it.');

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 20_000);

  // The function on this host first, then the public deployment: a static host
  // and the Android shell have no function of their own.
  const endpoints = [importEndpoint(), ...apiCandidates('/api/spotify')].filter(
    (value, index, all) => all.indexOf(value) === index,
  );

  try {
    let missing = 0;
    for (const endpoint of endpoints) {
      let body: Answer;
      try {
        const res = await fetch(`${endpoint}?id=${id}`, {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        const text = await res.text();
        try {
          body = JSON.parse(text) as Answer;
        } catch {
          // The app's own HTML came back: this host has no function to call.
          throw new LinkTracksUnavailable();
        }
        if (!res.ok) {
          if (body.error === 'playlist_not_found') {
            throw new Error(
              'Spotify has no public view of that playlist. Check the link, or use a public playlist.',
            );
          }
          throw new Error(body.hint ?? 'The playlist could not be read. Try again in a moment.');
        }
      } catch (error) {
        if (error instanceof LinkTracksUnavailable) {
          missing += 1;
          continue;
        }
        throw error;
      }

      const tracks = Array.isArray(body.tracks) ? body.tracks : [];
      if (tracks.length === 0) {
        throw new Error('Spotify returned no songs for that playlist. Check that it is public.');
      }
      return {
        id,
        name: body.name?.trim() || 'Spotify playlist',
        owner: body.owner?.trim() || null,
        cover: body.cover ?? null,
        tracks,
        truncated: Boolean(body.truncated),
      };
    }
    if (missing === endpoints.length) throw new LinkTracksUnavailable();
    throw new Error('The playlist could not be read. Try again in a moment.');
  } catch (error) {
    if (error instanceof LinkTracksUnavailable) throw error;
    if (signal?.aborted) throw new Error('Import cancelled.');
    if (error instanceof Error && /abort/i.test(error.message)) {
      throw new Error('Spotify took too long to answer. Try again.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export interface LinkImportOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/**
 * The whole import from a shared link: read every song, match each one to its
 * own upload, and return a playlist that keeps Spotify's order and metadata.
 */
export async function importSpotifyLink(
  input: string,
  options: LinkImportOptions = {},
): Promise<ImportResult> {
  const view = await readLinkedPlaylist(input, options.signal);

  const stubs = view.tracks.map((song) =>
    spotifyTrack({
      id: song.id,
      title: song.title,
      artist: song.artist,
      durationMs: song.durationMs,
      playable: song.playable,
    }),
  );

  const tracks = await matchSpotifyTracks(stubs, {
    onProgress: options.onProgress,
    signal: options.signal,
    concurrency: 3,
  });

  const now = Date.now();
  const owner = view.owner;
  return {
    playlist: {
      id: `spotify:${view.id}`,
      name: view.name,
      description:
        `Imported from a public Spotify link${owner ? ` · ${owner}` : ''}. ` +
        'Each song plays in full in YouTube’s official player inside Anniefy once it is matched to its own upload.',
      cover: view.cover ?? stubs.find((stub) => stub.art)?.art ?? null,
      tracks,
      isPublic: false,
      ownerId: null,
      kind: 'imported',
      provider: owner ? `${SPOTIFY_LINK_PROVIDER} · ${owner}` : SPOTIFY_LINK_PROVIDER,
      externalUrl: `https://open.spotify.com/playlist/${view.id}`,
      createdAt: now,
      updatedAt: now,
    },
    total: stubs.length,
    matched: tracks.filter((track) => Boolean(track.youtube?.videoId)).length,
    reported: stubs.length,
    truncated: view.truncated,
  };
}

