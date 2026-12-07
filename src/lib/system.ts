import type { LibraryData, Playlist, Track } from '../types';
import cafeRaw from '../data/cafe.json';
import mainMixRaw from '../data/main-mix.json';
import tateRaw from '../data/tate-mcrae.json';
import { SEED } from './catalog';

/** The listener's own Spotify playlist, imported with her permission and matched to playable uploads. */
export const CAFE = cafeRaw.playlist as unknown as Playlist;
export const CAFE_TOTAL = cafeRaw.total;
export const CAFE_PLAYABLE = CAFE.tracks.filter((track) => track.playable).length;
export const CAFE_FULL = CAFE_PLAYABLE;

/**
 * The main playlist: the car mix, imported from Spotify. Its snapshot carries
 * every song in the mix — a full independent upload where one honestly exists,
 * otherwise the official YouTube upload, which plays in full in YouTube's own
 * player (attached offline by `scripts/build-ytmusic-links.mjs`).
 */
export const MAIN_MIX = mainMixRaw.playlist as unknown as Playlist;
export const MAIN_MIX_TOTAL = mainMixRaw.total;
export const MAIN_MIX_FULL = MAIN_MIX.tracks.filter((track) => track.playable).length;

/**
 * Every Tate McRae recording the Audiometa catalogue holds, built offline and
 * matched to its official YouTube upload, so every one plays in full.
 */
export const TATE = tateRaw.playlist as unknown as Playlist;

export const CURATED: Playlist[] = [MAIN_MIX, TATE, CAFE, ...SEED.playlists];

const GENRE_SHELVES: Record<string, { name: string; description: string }> = {
  'Lo-Fi': { name: 'Lo-fi study room', description: 'Warm loops for deep work.' },
  Electronic: { name: 'Neon circuit', description: 'Independent club music, no gatekeepers.' },
  'Hip-Hop/Rap': { name: 'Bars first', description: 'Underground rap straight from the artists.' },
  Rock: { name: 'Amped', description: 'Loud, live and self-released.' },
  Jazz: { name: 'After hours', description: 'Late-set jazz from independent players.' },
  Classical: { name: 'Quiet strings', description: 'Modern classical and neoclassical.' },
  Pop: { name: 'Pop, unfenced', description: 'Hooky independent pop.' },
  Alternative: { name: 'Bedroom anthems', description: 'Indie and alternative from the source.' },
  Instrumental: { name: 'No words needed', description: 'Instrumental beds and soundscapes.' },
  Afrobeats: { name: 'Sunlit rhythm', description: 'Afrobeats from independent artists.' },
  'R&B/Soul': { name: 'Velvet hours', description: 'Soul and R&B, self-released.' },
};

export function genreShelf(genre: string): Playlist | null {
  const meta = GENRE_SHELVES[genre];
  if (!meta) return null;
  const tracks = SEED.tracks.filter((track) => track.genre === genre && track.playable).slice(0, 40);
  if (tracks.length < 4) return null;
  return {
    id: `shelf:${genre}`,
    name: meta.name,
    description: meta.description,
    cover: tracks.find((track) => track.art)?.art ?? null,
    tracks,
    isPublic: true,
    ownerId: null,
    kind: 'audius',
    provider: 'Anniefy shelves',
    externalUrl: null,
    createdAt: 0,
    updatedAt: 0,
  };
}

export function curatedPlaylists(): Playlist[] {
  const shelves = Object.keys(GENRE_SHELVES)
    .map(genreShelf)
    .filter((playlist): playlist is Playlist => Boolean(playlist));
  return [...CURATED, ...shelves];
}

export function findPlaylist(id: string, lib: LibraryData | null): Playlist | null {
  const owned = lib?.playlists.find((playlist) => playlist.id === id);
  if (owned) return owned;
  return curatedPlaylists().find((playlist) => playlist.id === id) ?? null;
}

export function allTracks(...groups: readonly Track[][]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const group of groups) {
    for (const track of group) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      out.push(track);
    }
  }
  return out;
}
