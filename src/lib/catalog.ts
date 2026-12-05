import type { Artist, Playlist, Track } from '../types';
import seed from '../data/catalog.json';
import * as audius from './audius';
import * as deezer from './deezer';
import * as archive from './providers/archive';
import { searchEverywhere } from './providers/registry';
import type { ProviderReport } from './providers/types';

// Ranking and duplicate handling live in one module shared with the provider
// layer; they are re-exported here because the app has always imported them
// from the catalogue.
export { isVersionUpload, mergeTracks } from './rank';

interface Seed {
  generatedAt: string;
  tracks: Track[];
  artists: Artist[];
  playlists: Playlist[];
}

export const SEED = seed as unknown as Seed;

export interface Genre {
  label: string;
  value: string;
  /** Tailwind gradient classes used for the genre tile. */
  tint: string;
  blurb: string;
}

/** Audius' genre taxonomy, mapped onto the moods listeners actually browse. */
export const GENRES: Genre[] = [
  { label: 'Pop', value: 'Pop', tint: 'from-pink/70 via-fuchsia-600/40 to-transparent', blurb: 'Hooks, all day' },
  { label: 'Hip-hop', value: 'Hip-Hop/Rap', tint: 'from-amber-400/60 via-orange-600/30 to-transparent', blurb: 'Bars and beats' },
  { label: 'R&B', value: 'R&B/Soul', tint: 'from-rose-400/60 via-purple-600/30 to-transparent', blurb: 'Slow-burn soul' },
  { label: 'Rock', value: 'Rock', tint: 'from-red-500/60 via-zinc-600/30 to-transparent', blurb: 'Loud and live' },
  { label: 'Electronic', value: 'Electronic', tint: 'from-violet/70 via-indigo-600/30 to-transparent', blurb: 'Synth and circuit' },
  { label: 'Classical', value: 'Classical', tint: 'from-sky-300/50 via-slate-600/20 to-transparent', blurb: 'Strings and space' },
  { label: 'Jazz', value: 'Jazz', tint: 'from-yellow-300/50 via-amber-700/30 to-transparent', blurb: 'Late-set swing' },
  { label: 'Indie', value: 'Alternative', tint: 'from-mint/60 via-emerald-700/20 to-transparent', blurb: 'Bedroom anthems' },
  { label: 'Afrobeats', value: 'Afrobeats', tint: 'from-orange-400/60 via-lime-500/20 to-transparent', blurb: 'Sunlit rhythm' },
  { label: 'Lo-fi', value: 'Lo-Fi', tint: 'from-slate-300/40 via-violet-700/30 to-transparent', blurb: 'Study companions' },
  { label: 'Instrumental', value: 'Instrumental', tint: 'from-teal-300/50 via-cyan-800/30 to-transparent', blurb: 'Words not needed' },
];

export const MOODS = ['Chill', 'Energetic', 'Happy', 'Dark', 'Romantic', 'Focus', 'Party', 'Melancholy'];

export function genreLabel(value: string | null | undefined): string {
  if (!value) return 'Music';
  return GENRES.find((g) => g.value === value)?.label ?? value;
}

export function genreTint(value: string | null | undefined): string {
  return GENRES.find((g) => g.value === value)?.tint ?? 'from-violet/60 via-indigo-700/20 to-transparent';
}

export function dedupe(tracks: readonly Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const track of tracks) {
    if (seen.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
  }
  return out;
}

function offlineTracks(predicate?: (track: Track) => boolean): Track[] {
  return SEED.tracks.filter(predicate ?? (() => true));
}

async function guarded<T>(run: () => Promise<T>, fallback: T, onFallback?: () => void): Promise<T> {
  try {
    const value = await run();
    if (Array.isArray(value) && value.length === 0) return fallback;
    return value;
  } catch {
    onFallback?.();
    return fallback;
  }
}

export interface HomeFeed {
  trending: Track[];
  fresh: Track[];
  underground: Track[];
  editorial: Playlist[];
  byGenre: Record<string, Track[]>;
  offline: boolean;
}

export async function homeFeed(): Promise<HomeFeed> {
  let offline = false;
  const mark = () => {
    offline = true;
  };

  const [trending, fresh, underground, editorial] = await Promise.all([
    guarded(() => audius.trendingTracks({ time: 'week', limit: 24 }), offlineTracks().slice(0, 24), mark),
    guarded(() => audius.trendingTracks({ time: 'month', limit: 24 }), offlineTracks().slice(24, 48), mark),
    guarded(() => audius.undergroundTracks({ limit: 18 }), offlineTracks().slice(48, 66), mark),
    guarded(() => audius.trendingPlaylists(8), SEED.playlists.slice(0, 8), mark),
  ]);

  return { trending, fresh, underground, editorial, byGenre: {}, offline };
}

export async function genreTracks(genre: string): Promise<Track[]> {
  return guarded(
    () => audius.trendingTracks({ genre, time: 'month', limit: 30 }),
    offlineTracks((track) => track.genre === genre),
  );
}

export interface SearchResults {
  tracks: Track[];
  artists: Artist[];
  playlists: Playlist[];
  /** Per-provider outcome, so the UI can show which sources answered. */
  reports: ProviderReport[];
}

export async function searchAll(query: string): Promise<SearchResults> {
  // Search must show what the catalogues actually have. The bundled snapshot is
  // an offline sample, and quietly returning it here made local demo songs look
  // like real search results, so an outage now reads as an outage.
  const [everywhere, artists, playlists] = await Promise.all([
    searchEverywhere(query).catch(() => ({ tracks: [] as Track[], reports: [] as ProviderReport[] })),
    guarded(() => audius.searchArtists(query), []),
    guarded(() => audius.searchPlaylists(query), []),
  ]);
  return { tracks: everywhere.tracks, artists, playlists, reports: everywhere.reports };
}

/** Most-downloaded open recordings, for the homepage's Internet Archive shelf. */
export async function archiveHighlights(limit = 12): Promise<Track[]> {
  return guarded(() => archive.browse(limit), []);
}

/** App ids are namespaced (`audius:…`); provider calls need the raw id. */
function providerId(id: string): string {
  return id.replace(/^(audius|deezer|spotify|archive|jamendo|ccmixter|local|shelf):/, '');
}

export async function albumPage(id: string): Promise<Playlist | null> {
  const local = SEED.playlists.find((playlist) => playlist.id === id);
  if (id.startsWith('spotify:') || id.startsWith('shelf:')) return local ?? null;
  if (id.startsWith('archive:')) {
    try {
      return (await archive.release(providerId(id))) ?? local ?? null;
    } catch {
      return local ?? null;
    }
  }
  if (id.startsWith('jamendo:') || id.startsWith('ccmixter:')) return local ?? null;
  if (id.startsWith('deezer:')) {
    try {
      return (await deezer.getAlbum(providerId(id))) ?? local ?? null;
    } catch {
      return local ?? null;
    }
  }
  try {
    return (await audius.getPlaylist(providerId(id))) ?? local ?? null;
  } catch {
    return local ?? null;
  }
}

export async function artistPage(id: string): Promise<{
  artist: Artist | null;
  tracks: Track[];
  albums: Playlist[];
}> {
  const fallback = SEED.artists.find((artist) => artist.id === id) ?? null;
  const rawId = providerId(id);
  try {
    const [artist, tracks, albums] = await Promise.all([
      audius.getArtist(rawId),
      audius.getArtistTracks(rawId),
      audius.getArtistAlbums(rawId),
    ]);
    return { artist: artist ?? fallback, tracks, albums };
  } catch {
    return {
      artist: fallback,
      tracks: offlineTracks((track) => track.artistId === id),
      albums: SEED.playlists.filter((playlist) => playlist.provider.includes(fallback?.name ?? '\u0000')).slice(0, 6),
    };
  }
}

export async function newThisWeek(): Promise<Track[]> {
  return guarded(() => audius.trendingTracks({ time: 'allTime', limit: 24 }), offlineTracks().slice(66, 90));
}
