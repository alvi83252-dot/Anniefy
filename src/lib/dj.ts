import type { LibraryData, Track } from '../types';
import { SEED, dedupe } from './catalog';
import { CAFE } from './system';

/**
 * The DJ is a local radio host, not a model call: every line is written from
 * the playlist being played, the listener's history and the clock, so nothing
 * about the listener leaves the device.
 */

export type Rng = () => number;

const MAX_QUEUE = 60;
const MIX_ID = 'mix';

export interface DjSource {
  id: string;
  label: string;
  detail: string;
  cover?: string | null;
  tracks: Track[];
}

export function canStream(track: Track): boolean {
  return Boolean(track.playable && track.audioUrl);
}

function pick<T>(items: readonly T[], rng: Rng): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Keeps the same artist from landing twice in a row when there is a choice. */
function spreadArtists(queue: Track[]): Track[] {
  const out = [...queue];
  for (let i = 1; i < out.length; i += 1) {
    if (out[i].artist !== out[i - 1].artist) continue;
    const swap = out.findIndex((track, index) => index > i && track.artist !== out[i - 1].artist);
    if (swap > i) [out[i], out[swap]] = [out[swap], out[i]];
  }
  return out;
}

/** Everything the DJ can be pointed at, best (most familiar) first. */
export function buildSources(lib: LibraryData): DjSource[] {
  const sources: DjSource[] = [];
  const cafe = CAFE.tracks.filter(canStream);
  const liked = dedupe(lib.liked.filter(canStream));
  const recent = dedupe(lib.history.map((entry) => entry.track).filter(canStream));
  const mix = dedupe([...liked, ...cafe, ...recent, ...SEED.tracks.filter(canStream)]);
  const fromPlaylists = dedupe(lib.playlists.flatMap((playlist) => playlist.tracks).filter(canStream));
  const everything = dedupe([...mix, ...fromPlaylists]);

  if (mix.length > 0) {
    sources.push({
      id: MIX_ID,
      label: 'Your mix',
      detail: `${mix.length} songs from your taste, Cafe and the catalogue`,
      cover: liked[0]?.art ?? CAFE.cover,
      tracks: mix,
    });
  }

  // One set that is not a playlist at all: every song the app can actually
  // stream, whatever shelf it came from.
  if (everything.length > mix.length) {
    sources.push({
      id: 'everything',
      label: 'Every song here',
      detail: `${everything.length} songs, all shelves and your playlists`,
      cover: everything.find((track) => track.art)?.art ?? null,
      tracks: everything,
    });
  }

  if (cafe.length > 0) {
    sources.push({
      id: `playlist:${CAFE.id}`,
      label: CAFE.name,
      detail: `${cafe.length} of ${CAFE.tracks.length} songs play here`,
      cover: CAFE.cover,
      tracks: cafe,
    });
  }

  for (const playlist of lib.playlists) {
    const streamable = playlist.tracks.filter(canStream);
    if (streamable.length === 0) continue;
    sources.push({
      id: `playlist:${playlist.id}`,
      label: playlist.name,
      detail: `${streamable.length} songs · ${playlist.provider}`,
      cover: playlist.cover,
      tracks: streamable,
    });
  }

  if (liked.length > 0) {
    sources.push({
      id: 'liked',
      label: 'Liked Songs',
      detail: `${liked.length} saved`,
      cover: liked[0]?.art ?? null,
      tracks: liked,
    });
  }

  if (recent.length >= 4) {
    sources.push({
      id: 'recent',
      label: 'Recently played',
      detail: 'Your last few sessions',
      cover: recent[0]?.art ?? null,
      tracks: recent,
    });
  }

  return sources;
}

/** The imported Cafe playlist is the default set, as it is the listener's own. */
export function defaultSourceId(sources: readonly DjSource[]): string {
  const cafe = sources.find((source) => source.id === `playlist:${CAFE.id}`);
  return cafe?.id ?? sources[0]?.id ?? '';
}

/**
 * Builds the set: favourites are woven through the running order rather than
 * dumped at the front, and closed-door tracks (no audio URL) are dropped so a
 * set never stops to say "this one won't play".
 */
export function planDjQueue(
  tracks: readonly Track[],
  lib: LibraryData,
  rng: Rng = Math.random,
  limit = MAX_QUEUE,
): Track[] {
  const unique = dedupe(tracks.filter(canStream));
  if (unique.length === 0) return [];

  const liked = new Set(lib.liked.map((track) => track.id));
  const plays = new Map<string, number>();
  for (const entry of lib.history) plays.set(entry.track.id, (plays.get(entry.track.id) ?? 0) + 1);

  const favourites: Track[] = [];
  const rest: Track[] = [];
  for (const track of unique) {
    if (liked.has(track.id) || (plays.get(track.id) ?? 0) > 0) favourites.push(track);
    else rest.push(track);
  }

  const familiar = shuffle(favourites, rng);
  const fresh = shuffle(rest, rng);
  const queue: Track[] = [];
  const target = Math.min(limit, unique.length);

  while (queue.length < target) {
    const takeFavourite = familiar.length > 0 && (fresh.length === 0 || rng() < 0.45);
    const next = takeFavourite ? familiar.shift() : fresh.shift();
    if (!next) break;
    queue.push(next);
  }

  return spreadArtists(queue);
}

export function partOfDay(now = Date.now()): 'late night' | 'morning' | 'afternoon' | 'evening' {
  const hour = new Date(now).getHours();
  if (hour < 5) return 'late night';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export interface OpeningContext {
  sourceLabel: string;
  first: Track | null;
  now?: number;
  rng?: Rng;
}

export function buildOpening({ sourceLabel, first, now = Date.now(), rng = Math.random }: OpeningContext): string {
  const hello = pick(
    [
      `${capitalise(partOfDay(now))}. I'm your Anniefy DJ, and ${sourceLabel} is my set.`,
      `${capitalise(partOfDay(now))}. I'm taking over with ${sourceLabel}.`,
      `${capitalise(partOfDay(now))}. Here's ${sourceLabel}, picked around what you actually play.`,
    ],
    rng,
  );
  if (!first) return hello;
  return `${hello} Opening with ${first.artist} — ${first.title}.`;
}

export interface IntroContext {
  track: Track;
  previous: Track | null;
  sourceLabel: string;
  lib: LibraryData;
  rng?: Rng;
}

/** The line spoken over the first few seconds of a song. */
export function buildIntro({ track, previous, sourceLabel, lib, rng = Math.random }: IntroContext): string {
  const lines: string[] = [];

  if (previous) {
    lines.push(
      pick([`That was ${previous.title}.`, `${previous.title}, done.`, `Good one — ${previous.title}.`], rng),
    );
  }

  lines.push(
    pick(
      [
        `Here's ${track.title} by ${track.artist}.`,
        `Next up: ${track.artist} with ${track.title}.`,
        `${track.title}, from ${track.artist}.`,
        `Keeping it going with ${track.title} — ${track.artist}.`,
      ],
      rng,
    ),
  );

  const colour: string[] = [];
  const plays = lib.history.filter((entry) => entry.track.id === track.id).length;
  if (plays >= 3) colour.push(`You've come back to this ${plays} times.`);
  else if (lib.liked.some((entry) => entry.id === track.id)) colour.push('This is one you saved.');
  if (track.year) colour.push(`From ${track.year}.`);
  if (rng() < 0.22) colour.push(`Still inside ${sourceLabel}.`);

  const notes = colour.filter(() => rng() < 0.6).slice(0, 2);
  if (notes.length > 0) lines.push(...notes);
  else if (rng() < 0.25) lines.push(pick(['Settle in.', 'Turn it up a little.', 'This is the good part.'], rng));

  return lines.join(' ');
}
