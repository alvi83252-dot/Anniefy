import type { LibraryData, Playlist, Track } from '../types';
import cafeRaw from '../data/cafe.json';
import { SEED } from './catalog';

/** The listener's own Spotify playlist, imported with her permission and matched to playable uploads. */
export const CAFE = cafeRaw.playlist as unknown as Playlist;
export const CAFE_TOTAL = cafeRaw.total;
export const CAFE_PLAYABLE = CAFE.tracks.filter((track) => track.playable).length;
export const CAFE_FULL = CAFE.tracks.filter((track) => track.playable && !track.preview).length;
export const CAFE_PREVIEWS = CAFE.tracks.filter((track) => track.preview).length;

export const CURATED: Playlist[] = [CAFE, ...SEED.playlists];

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
