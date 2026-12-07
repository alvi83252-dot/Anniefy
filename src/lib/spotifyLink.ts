import type { Playlist } from '../types';
import { parsePlaylistId } from './spotify';

/**
 * A shared link is enough to add a playlist. Spotify's Web API needs a token
 * to list tracks, but its public oEmbed endpoint does not, so Anniefy stores
 * the playlist's name and cover — no new tab, no sign-in, no token. Importing
 * it again with a token reads the songs and makes them playable here.
 */

export const SPOTIFY_LINK_PROVIDER = 'Spotify link · plays in Anniefy';

interface OEmbedResponse {
  title?: string;
  thumbnail_url?: string;
}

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
      'Added from a shared Spotify link: its public name and cover only. Import it again with a token to read its songs and play them here.',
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
    const data = (await res.json()) as OEmbedResponse;
    return linkedPlaylist(id, { title: data.title, cover: data.thumbnail_url ?? null });
  } catch {
    return linkedPlaylist(id);
  } finally {
    clearTimeout(timer);
  }
}
