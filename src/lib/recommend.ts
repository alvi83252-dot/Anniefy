import type { LibraryData, Track } from '../types';

const DAY = 86_400_000;

export interface RecSection {
  id: string;
  title: string;
  reason: string;
  tracks: Track[];
}

function bump(map: Map<string, number>, key: string | null | undefined, amount: number): void {
  if (!key) return;
  map.set(key, (map.get(key) ?? 0) + amount);
}

/**
 * A deliberately small, dependency-free recommender: it scores the available
 * catalogue against what the listener actually plays and saves, with recency
 * decay, and never needs a paid AI service.
 */
export function tasteProfile(lib: LibraryData, now = Date.now()): {
  genres: Map<string, number>;
  artists: Map<string, number>;
  played: Set<string>;
} {
  const genres = new Map<string, number>();
  const artists = new Map<string, number>();
  const played = new Set<string>();

  for (const track of lib.liked) {
    bump(genres, track.genre, 2);
    bump(artists, track.artistId ?? track.artist, 2);
  }

  for (const entry of lib.history) {
    played.add(entry.track.id);
    const ageDays = Math.max(0, (now - entry.at) / DAY);
    const weight = 1 / (1 + ageDays / 10);
    bump(genres, entry.track.genre, weight);
    bump(artists, entry.track.artistId ?? entry.track.artist, weight * 1.6);
  }

  return { genres, artists, played };
}

function score(track: Track, profile: ReturnType<typeof tasteProfile>): number {
  const genre = profile.genres.get(track.genre ?? '') ?? 0;
  const artist = profile.artists.get(track.artistId ?? track.artist) ?? 0;
  return genre * 1.1 + artist * 2.2;
}

export function topGenres(lib: LibraryData, limit = 4): string[] {
  const { genres } = tasteProfile(lib);
  return [...genres.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([genre]) => genre);
}

export function topArtist(lib: LibraryData): { id: string; name: string } | null {
  const counts = new Map<string, { name: string; score: number }>();
  for (const track of lib.liked) {
    const key = track.artistId ?? track.artist;
    const prev = counts.get(key);
    counts.set(key, { name: track.artist, score: (prev?.score ?? 0) + 2 });
  }
  for (const entry of lib.history) {
    const key = entry.track.artistId ?? entry.track.artist;
    const prev = counts.get(key);
    counts.set(key, { name: entry.track.artist, score: (prev?.score ?? 0) + 1 });
  }
  const best = [...counts.entries()].sort((a, b) => b[1].score - a[1].score)[0];
  return best ? { id: best[0], name: best[1].name } : null;
}

/** Builds personalised shelves. Returns an empty list for a brand-new listener. */
export function buildSections(lib: LibraryData, pool: readonly Track[], limit = 12): RecSection[] {
  if (lib.liked.length === 0 && lib.history.length === 0) return [];

  const profile = tasteProfile(lib);
  const sections: RecSection[] = [];

  const forYou = pool
    .filter((track) => track.playable && !lib.liked.some((liked) => liked.id === track.id))
    .map((track) => ({ track, value: score(track, profile) }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)
    .map((entry) => entry.track);

  if (forYou.length >= 4) {
    sections.push({
      id: 'for-you',
      title: 'Made for you',
      reason: 'Picked from what you play and save',
      tracks: forYou,
    });
  }

  const artist = topArtist(lib);
  if (artist) {
    const related = pool
      .filter(
        (track) =>
          track.playable &&
          (track.artistId ?? track.artist) === artist.id &&
          !profile.played.has(track.id),
      )
      .slice(0, limit);
    if (related.length >= 3) {
      sections.push({
        id: 'more-artist',
        title: `More from ${artist.name}`,
        reason: 'Because you keep coming back',
        tracks: related,
      });
    }
  }

  const genre = topGenres(lib, 1)[0];
  if (genre) {
    const genreTracks = pool
      .filter(
        (track) =>
          track.playable &&
          track.genre === genre &&
          !profile.played.has(track.id) &&
          !forYou.some((t) => t.id === track.id),
      )
      .slice(0, limit);
    if (genreTracks.length >= 4) {
      sections.push({
        id: 'genre-pick',
        title: `Your ${genre.toLowerCase()} streak`,
        reason: 'A fresh run through your favourite genre',
        tracks: genreTracks,
      });
    }
  }

  const fresh = pool
    .filter((track) => track.playable && !profile.played.has(track.id))
    .filter((track) => !forYou.some((t) => t.id === track.id))
    .slice(24, 36)
    .slice(0, limit);
  if (fresh.length >= 4) {
    sections.push({
      id: 'discover-new',
      title: 'Something new',
      reason: 'You have not heard these yet',
      tracks: fresh,
    });
  }

  return sections;
}

export function relatedTracks(current: Track, pool: readonly Track[], limit = 10): Track[] {
  return pool
    .filter((track) => track.id !== current.id && track.playable)
    .map((track) => ({
      track,
      value:
        (track.genre && track.genre === current.genre ? 2 : 0) +
        (track.artist === current.artist ? 3 : 0) +
        (track.year && track.year === current.year ? 0.5 : 0) +
        Math.random() * 0.4,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)
    .map((entry) => entry.track);
}
