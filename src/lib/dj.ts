import type { LibraryData, Track } from '../types';
import { SEED, dedupe, isVersionUpload, searchAll } from './catalog';
import { CAFE } from './system';

/**
 * The DJ is a local radio host, not a model call: every line is written from
 * the playlist being played, the listener's history and the clock, so nothing
 * about the listener leaves the device.
 */

export type Rng = () => number;

export const MAX_QUEUE = 60;
const MIX_ID = 'mix';

export interface DjSource {
  id: string;
  label: string;
  detail: string;
  cover?: string | null;
  tracks: Track[];
  /** An imported playlist: its songs are matched to open uploads when it starts. */
  imported?: boolean;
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
/**
 * The DJ only plays the recording, never a rework of it: a remix, a cover, a
 * live take or a sped-up edit is a different song, so it stays out of the set.
 */
export function spins(track: Track): boolean {
  return canStream(track) && !isVersionUpload(track);
}

export function buildSources(lib: LibraryData): DjSource[] {
  const sources: DjSource[] = [];
  const cafe = CAFE.tracks.filter(spins);
  const liked = dedupe(lib.liked.filter(spins));
  const recent = dedupe(lib.history.map((entry) => entry.track).filter(spins));
  const mix = dedupe([...liked, ...cafe, ...recent, ...SEED.tracks.filter(spins)]);
  const fromPlaylists = dedupe(lib.playlists.flatMap((playlist) => playlist.tracks).filter(spins));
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
    const playable = playlist.tracks.filter(spins);
    const imported = playlist.kind === 'imported';
    if (playlist.tracks.length === 0) continue;
    // An imported playlist is offered even before its songs are matched: the
    // set matches them when it starts instead of hiding the listener's own list.
    if (playable.length === 0 && !imported) continue;
    sources.push({
      id: `playlist:${playlist.id}`,
      label: playlist.name,
      detail: imported
        ? playable.length === playlist.tracks.length
          ? `${playlist.tracks.length} songs · ${playlist.provider}`
          : `${playlist.tracks.length} songs — ${playable.length} play here now, the rest are matched when the set starts`
        : `${playable.length} songs · ${playlist.provider}`,
      cover: playlist.cover,
      tracks: imported ? playlist.tracks : playable,
      imported,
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
  const unique = dedupe(tracks.filter(spins));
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
      `${capitalise(partOfDay(now))} on Anniefy. I'm your DJ, and this is ${sourceLabel}.`,
      `Hey, it's ${partOfDay(now)}. You're on Anniefy, and I've got ${sourceLabel} lined up.`,
      `${capitalise(partOfDay(now))} here. I'm taking over with ${sourceLabel}, picked around what you actually play.`,
    ],
    rng,
  );
  if (!first) return hello;
  return `${hello} Let's open with ${first.artist}, and ${first.title}.`;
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
      pick(
        [
          `That was ${previous.title}, from ${previous.artist}.`,
          `${previous.title}, by ${previous.artist}. Done.`,
          `Good one, that was ${previous.title}.`,
        ],
        rng,
      ),
    );
  }

  lines.push(
    pick(
      [
        `Here's ${track.title}, from ${track.artist}.`,
        `Next up, ${track.artist} with ${track.title}.`,
        `This one's ${track.title}, by ${track.artist}.`,
        `Keeping it moving with ${track.artist}, and ${track.title}.`,
      ],
      rng,
    ),
  );

  const colour: string[] = [];
  const plays = lib.history.filter((entry) => entry.track.id === track.id).length;
  if (plays >= 3) colour.push(`You've come back to this one ${plays} times, so you know it.`);
  else if (lib.liked.some((entry) => entry.id === track.id)) colour.push('This is one you saved.');
  // The album is only worth saying when it is a real release, not a filename.
  if (track.album && track.album !== track.title) {
    colour.push(
      pick([`Off the album ${track.album}.`, `That's from ${track.album}.`, `Lifted off ${track.album}.`], rng),
    );
  }
  if (track.year) colour.push(`This goes back to ${track.year}.`);
  if (rng() < 0.22) colour.push(`Still inside ${sourceLabel}.`);

  const notes = colour.filter(() => rng() < 0.6).slice(0, 2);
  if (notes.length > 0) lines.push(...notes);
  else if (rng() < 0.25) {
    lines.push(pick(['Settle in.', 'Turn it up a little.', 'This is the good part.'], rng));
  }

  return lines.join(' ');
}

/**
 * How much the DJ says. Radio is mostly music: a quiet host introduces one song
 * in three, a balanced one introduces every song and chips in now and then, and
 * a chatty one is always on the microphone.
 */
export type DjFrequency = 'quiet' | 'balanced' | 'chatty';

export type AnnouncementKind = 'welcome' | 'playlist' | 'intro' | 'update' | 'recommendation';

export interface AnnouncementPrefs {
  welcome: boolean;
  intros: boolean;
  updates: boolean;
  recommendations: boolean;
  playlists: boolean;
}

/** Whether a kind of line belongs in this hour at all. */
export function shouldSpeak(kind: AnnouncementKind, frequency: DjFrequency, spokenCount: number): boolean {
  if (kind === 'welcome' || kind === 'playlist') return true;
  if (kind === 'intro') return frequency === 'quiet' ? spokenCount % 3 === 0 : true;
  // Updates and recommendations are the icing: never without an intro culture.
  if (frequency === 'quiet') return false;
  if (frequency === 'balanced') return spokenCount % 2 === 0;
  return true;
}

export interface SetQuestionContext {
  sourceLabel: string;
  count: number;
  rng?: Rng;
}

/**
 * The DJ asking before an imported playlist starts: straight through in the
 * order it was saved, or a set built around what this listener already plays.
 */
export function buildSetQuestion({ sourceLabel, count, rng = Math.random }: SetQuestionContext): string {
  return pick(
    [
      `${sourceLabel} is loaded — ${count} songs. Want them in the order you saved them, or shall I mix it around what you already play?`,
      `I've got ${sourceLabel}, ${count} tracks. Straight through in order, or a set built from your own history?`,
      `${sourceLabel}, ${count} songs. Say the word: in order, or mixed with what you keep coming back to.`,
    ],
    rng,
  );
}

export function buildWelcome({ now = Date.now() }: { now?: number } = {}): string {
  const hour = new Date(now).getHours();
  const greeting = hour < 5 ? 'Still up' : hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
  return `${greeting} — you're on Anniefy. I'm your DJ: pick a set, or press play and I'll take it from here.`;
}

export function buildPlaylistIntro({
  sourceLabel,
  count,
  rng = Math.random,
}: {
  sourceLabel: string;
  count: number;
  rng?: Rng;
}): string {
  return pick(
    [
      `This is ${sourceLabel} — ${count} tracks, and every one of them plays here.`,
      `${sourceLabel}, ${count} songs, no filler. Let's go.`,
      `We're running ${sourceLabel} tonight. ${count} tracks deep.`,
    ],
    rng,
  );
}

/**
 * The occasional aside between songs: what has been playing, what time it is,
 * where the set has got to. Never twice in a row for the same track.
 */
export function buildUpdate({
  track,
  lib,
  now = Date.now(),
  songsPlayed = 0,
  rng = Math.random,
}: {
  track: Track;
  lib: LibraryData;
  now?: number;
  songsPlayed?: number;
  rng?: Rng;
}): string {
  const options: string[] = [];
  const plays = lib.history.filter((entry) => entry.track.artist === track.artist).length;
  if (plays >= 4) options.push(`${track.artist} keeps turning up in your history — ${plays} plays and counting.`);
  if (track.year) options.push(`${track.artist}, ${track.year}. Still holds up.`);
  if (songsPlayed >= 6) options.push(`${songsPlayed} songs in and the set is holding together nicely.`);
  options.push(
    `${capitalise(partOfDay(now))} is the right time for ${track.genre ?? 'this one'}.`,
    `Quick check-in: you're listening to Anniefy, and this is ${track.artist}.`,
    `No requests needed — I've got the room from here.`,
  );
  return pick(options, rng);
}

/** Points at the next song so the listener knows what is coming, not what is over. */
export function buildRecommendation({
  track,
  next,
  lib,
  rng = Math.random,
}: {
  track: Track;
  next: Track;
  lib: LibraryData;
  rng?: Rng;
}): string {
  const saved = lib.liked.some((entry) => entry.id === next.id);
  const options = [
    `Coming up after this: ${next.artist}, with ${next.title}.`,
    `Stay with me — ${next.artist} is next.`,
    `If this is your tempo, ${next.title} from ${next.artist} lands right after.`,
  ];
  if (saved) options.push(`${next.title} is up next, and it's one you saved.`);
  if (next.genre && track.genre && next.genre === track.genre) {
    options.push(`Keeping the ${next.genre.toLowerCase()} run going with ${next.artist}.`);
  }
  return pick(options, rng);
}

export interface TrackLineContext {
  track: Track;
  previous: Track | null;
  next: Track | null;
  sourceLabel: string;
  lib: LibraryData;
  frequency: DjFrequency;
  /** 1 for the first track of the set. */
  spokenCount: number;
  allow: { intros: boolean; updates: boolean; recommendations: boolean };
  now?: number;
  rng?: Rng;
}

/**
 * One line per song, chosen rather than stacked: an introduction most of the
 * time, and now and then a recommendation or an update instead. Speaking twice
 * over the same song is what makes a DJ annoying.
 */
export function composeTrackLine(
  context: TrackLineContext,
): { text: string; kind: AnnouncementKind } | null {
  const { track, previous, next, sourceLabel, lib, frequency, spokenCount, allow, now, rng = Math.random } = context;

  const candidates: AnnouncementKind[] = [];
  if (allow.intros && shouldSpeak('intro', frequency, spokenCount)) candidates.push('intro', 'intro', 'intro');
  if (allow.recommendations && next && shouldSpeak('recommendation', frequency, spokenCount)) {
    candidates.push('recommendation');
  }
  if (allow.updates && shouldSpeak('update', frequency, spokenCount)) candidates.push('update');

  if (candidates.length === 0) return null;
  const kind = pick(candidates, rng);

  if (kind === 'recommendation' && next) {
    return { text: buildRecommendation({ track, next, lib, rng }), kind };
  }
  if (kind === 'update') {
    return { text: buildUpdate({ track, lib, now, songsPlayed: spokenCount, rng }), kind };
  }
  return {
    text: buildIntro({ track, previous, sourceLabel, lib, rng }),
    kind: 'intro',
  };
}

/** Mood words a listener types, mapped onto a catalogue search that works. */
const MOOD_HINTS: { words: string[]; query: string }[] = [
  { words: ['chill', 'relax', 'calm', 'easy', 'study', 'focus', 'lofi', 'lo-fi', 'sleep', 'quiet'], query: 'lo-fi' },
  { words: ['party', 'hype', 'energy', 'energetic', 'workout', 'gym', 'dance', 'club'], query: 'Electronic' },
  { words: ['sad', 'heartbreak', 'melancholy', 'cry', 'rain'], query: 'R&B/Soul' },
  { words: ['romantic', 'love', 'date', 'slow'], query: 'R&B/Soul' },
  { words: ['happy', 'sunny', 'feel good', 'good vibes'], query: 'Pop' },
  { words: ['rap', 'hip hop', 'hip-hop', 'bars'], query: 'Hip-Hop/Rap' },
  { words: ['rock', 'guitar', 'loud'], query: 'Rock' },
  { words: ['jazz', 'swing', 'late set'], query: 'Jazz' },
  { words: ['classical', 'strings'], query: 'Classical' },
  { words: ['afrobeats', 'afro', 'amapiano'], query: 'Afrobeats' },
];

export function moodQuery(value: string): string | null {
  const needle = value.toLowerCase();
  return MOOD_HINTS.find((hint) => hint.words.some((word) => needle.includes(word)))?.query ?? null;
}

/**
 * The set for whatever a listener names: an artist or song the catalogue knows
 * is used as-is, a mood word widens into a catalogue search so a set can still
 * start, and reworks only fill in when no actual recording can be played.
 */
export async function djSearch(value: string): Promise<{ tracks: Track[]; label: string }> {
  const term = value.trim();
  const label = `“${term}”`;
  if (!term) return { tracks: [], label };

  const direct = await searchAll(term);
  let tracks = dedupe(direct.tracks.filter(canStream));
  const originals = tracks.filter((track) => !isVersionUpload(track));
  if (originals.length >= 3) tracks = originals;
  if (tracks.length >= 3) return { tracks, label };

  const mood = moodQuery(term);
  if (!mood) return { tracks, label };

  const widened = await searchAll(mood);
  const extra = dedupe(widened.tracks.filter(canStream)).filter((track) => !isVersionUpload(track));
  return { tracks: dedupe([...tracks, ...extra]), label: `${label} · ${mood.toLowerCase()}` };
}
