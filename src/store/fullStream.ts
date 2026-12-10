import { create } from 'zustand';
import type { Playlist, Track } from '../types';
import { fullAudioFor, needsFullAudio, resolveRelease, RELEASE_CHUNK } from '../lib/fullAudio';
import { fullPlayerFor, releasePlayerFor } from '../lib/fullPlayer';
import { spotifyTrackId } from '../lib/spotify';
import { spotifyPlayerReady } from '../lib/spotifyPlayer';
import { useApp } from './app';
import { useEmbed } from './embed';
import { usePlayer } from './player';

/** Opening songs checked before a release is handed to its platform's player. */
const PROBE = 3;
/** Songs matched before an imported playlist starts playing. */
const OPENING = 6;
/** Most songs one press will look up, so a long playlist cannot spin forever. */
const MATCH_LIMIT = 60;

export interface PlaylistSet {
  /** Songs of the playlist that play here, in the playlist's own order. */
  tracks: Track[];
  /** Songs with no open upload of the same recording. */
  missing: Track[];
}

/** True for a song Anniefy can stream itself right now. */
function streamable(track: Track): boolean {
  return Boolean(track.playable && track.audioUrl);
}

/**
 * True for a song Anniefy cannot stream but a platform player can: YouTube for
 * its own upload (nearly every import carries one), Deezer for its catalogue,
 * and Spotify once the listener has switched its player on. Such a song keeps
 * its place in the set and is handed over when it comes up, so a playlist is
 * never cut down to the few songs that happen to have an open upload.
 */
function outsourced(track: Track): boolean {
  return Boolean(fullPlayerFor(track)) || (spotifyPlayerReady() && Boolean(spotifyTrackId(track)));
}

interface FullStreamStore {
  /** Id of the song currently being matched to a full upload, if any. */
  resolving: string | null;
  /** Progress while an imported playlist is being matched to open uploads. */
  preparing: { name: string; done: number; total: number } | null;
  /** Upgrades already found, so pressing play again is instant. */
  upgrades: Record<string, Track>;
  /** Returns the playable version, or null when only the platform has the song. */
  resolve: (track: Track) => Promise<Track | null>;
  /**
   * Plays a whole release in its own order, with every song in the queue.
   * Songs Anniefy streams start immediately; the others are matched to a full
   * upload while it plays. A release whose platform has a player of its own
   * (YouTube, Deezer) is handed to that player when nothing streams here.
   */
  playRelease: (tracks: readonly Track[], context: string, release?: Playlist) => Promise<void>;
  /**
   * Plays an imported playlist inside Anniefy, in its own order. Each song is
   * matched to a full independent upload of the same recording; the opening
   * songs are matched first so playback starts in seconds, the rest are matched
   * while it plays. A song with no open upload stays in the set while a
   * platform player holds it — YouTube for its own upload, Spotify when the
   * listener switched that player on — and only a song no player can reach is
   * left out. Resolves with the whole set, matches saved in, so the caller can
   * write it back without dropping a song.
   */
  playPlaylist: (playlist: Playlist) => Promise<PlaylistSet>;
}

export const useFullStream = create<FullStreamStore>((set, get) => ({
  resolving: null,
  preparing: null,
  upgrades: {},

  resolve: async (track) => {
    const known = get().upgrades[track.id];
    if (known) return known;

    set({ resolving: track.id });
    try {
      const upgraded = await fullAudioFor(track);
      if (upgraded) set((state) => ({ upgrades: { ...state.upgrades, [track.id]: upgraded } }));
      return upgraded;
    } finally {
      set({ resolving: null });
    }
  },

  playRelease: async (tracks, context, release) => {
    if (tracks.length === 0) return;

    const known = tracks.map((track) => get().upgrades[track.id] ?? track);
    const external = known.filter(needsFullAudio);
    if (external.length === 0) {
      usePlayer.getState().playQueue(known, 0, context);
      useApp.getState().recordPlay(known[0]);
      return;
    }

    if (release) {
      const platform = releasePlayerFor(release);
      // The release's own platform has a player (YouTube, Deezer) that plays it
      // whole: open that player instead of a partial set.
      if (platform && !known.some(streamable) && useEmbed.getState().showRelease(release)) return;
      if (!platform) {
        // Nothing streams here, but the songs have official uploads: start the
        // set rather than calling it empty. The engine hands each song to the
        // platform that owns it as it comes up.
        const elsewhere = known.filter((track) => needsFullAudio(track) && fullPlayerFor(track));
        if (!known.some(streamable) && elsewhere.length > 0) {
          usePlayer.getState().playQueue(known, 0, context);
          useApp.getState().recordPlay(known[0]);
          useApp
            .getState()
            .notify('Playing in YouTube’s official player, in order — press next when a song ends.');
          return;
        }
        // No player of its own (a Spotify import, an Audius album): play it the
        // way its own page does — match every song to an open upload, play the
        // ones that exist, leave the rest out instead of handing them elsewhere.
        await get().playPlaylist(release);
        return;
      }
    }

    // Check the opening songs, so a mainstream album falls back as quickly as
    // a single song would.
    const probe = (await Promise.all(external.slice(0, PROBE).map((track) => fullAudioFor(track)))).filter(
      (track): track is Track => Boolean(track),
    );
    const found = new Map(probe.map((track) => [track.id, track]));
    const queue = known.map((track) => found.get(track.id) ?? track);
    if (probe.length > 0) {
      set((state) => ({
        upgrades: { ...state.upgrades, ...Object.fromEntries(probe.map((track) => [track.id, track] as const)) },
      }));
    }

    const start = queue.findIndex(streamable);
    if (start < 0) {
      useApp.getState().notify('No full version of this release has an open upload yet — try again in a moment.');
      return;
    }

    // The whole release goes into the queue, in its own order: nothing is
    // dropped because Anniefy cannot stream it yet.
    usePlayer.getState().playQueue(queue, start, context);
    useApp.getState().recordPlay(queue[start]);

    // Fill the rest of the release while it plays, in track order, replacing
    // each song in place so the queue and the album stay aligned. Songs that
    // never match are skipped by the engine instead of opening another player.
    const remaining = external.filter((track) => !found.has(track.id));
    if (remaining.length === 0) return;

    await resolveRelease(remaining, {
      limit: remaining.length,
      // Stop filling if the listener moved on to something else.
      stillWanted: () => usePlayer.getState().context === context,
      onMatch: (track) => {
        usePlayer.getState().replace(track.id, track);
        set((state) => ({ upgrades: { ...state.upgrades, [track.id]: track } }));
      },
    });
  },

  playPlaylist: async (playlist) => {
    const label = playlist.name;
    const ordered = playlist.tracks.map((track) => get().upgrades[track.id] ?? track);

    if (ordered.length === 0) {
      useApp.getState().notify('This playlist has no songs yet — import it with its track list to play it here.');
      return { tracks: [], missing: [] };
    }

    // Everything plays here already: no lookup, straight into the player.
    const ready = ordered.filter(streamable);
    if (ready.length === ordered.length) {
      usePlayer.getState().playQueue(ordered, 0, label);
      useApp.getState().recordPlay(ordered[0]);
      return { tracks: ordered, missing: [] };
    }

    set({ preparing: { name: label, done: ready.length, total: ordered.length } });

    // Match the opening songs before pressing anything: the set starts in a
    // few seconds instead of after a hundred lookups.
    const opening = ordered.filter(needsFullAudio).slice(0, OPENING);
    const openingMatches = (await Promise.all(opening.map((track) => fullAudioFor(track)))).filter(
      (track): track is Track => Boolean(track),
    );
    if (openingMatches.length > 0) {
      set((state) => ({
        upgrades: {
          ...state.upgrades,
          ...Object.fromEntries(openingMatches.map((track) => [track.id, track] as const)),
        },
      }));
    }

    const matched = ordered.map((track) => get().upgrades[track.id] ?? track);
    const queue = matched.filter((track) => streamable(track) || outsourced(track));
    if (queue.length === 0) {
      set({ preparing: null });
      useApp.getState().notify(`No song in “${label}” has an open upload of the same recording yet.`);
      return { tracks: [], missing: ordered };
    }

    usePlayer.getState().playQueue(queue, 0, label);
    useApp.getState().recordPlay(queue[0]);

    // The opening song may be one only its platform can play. The engine hands
    // it over and moves on in order, so say where it went instead of leaving the
    // hand-off looking like a failure.
    if (!streamable(queue[0])) {
      const target = fullPlayerFor(queue[0]);
      useApp
        .getState()
        .notify(
          `No open upload of “${queue[0].title}” yet — playing it in ${target ? `${target.provider}’s official player` : 'the Spotify player'} instead. The rest follow in order.`,
        );
    }

    // Keep matching the rest while it plays. A song the queue already holds is
    // swapped in place; a later one joins the end, so the playlist's order is
    // kept. Playback never waits for this.
    const rest = ordered.filter(needsFullAudio).slice(OPENING, MATCH_LIMIT);
    let done = ready.length + opening.length;
    for (let index = 0; index < rest.length; index += RELEASE_CHUNK) {
      if (usePlayer.getState().context !== label) break;
      const chunk = rest.slice(index, index + RELEASE_CHUNK);
      const matches = (await Promise.all(chunk.map((track) => fullAudioFor(track)))).filter(
        (track): track is Track => Boolean(track),
      );
      for (const match of matches) {
        set((state) => ({ upgrades: { ...state.upgrades, [match.id]: match } }));
        usePlayer.getState().replace(match.id, match);
        const queued = usePlayer.getState().queue.some((track) => track.id === match.id && streamable(track));
        if (!queued) usePlayer.getState().enqueueLast(match);
      }
      done += chunk.length;
      set({ preparing: { name: label, done: Math.min(done, ordered.length), total: ordered.length } });
    }

    set({ preparing: null });

    const final = ordered.map((track) => get().upgrades[track.id] ?? track);
    return {
      // Every song keeps its place, so saving this back into the playlist never
      // shrinks it. `missing` is only what no player can reach at all.
      tracks: final,
      missing: final.filter((track) => !streamable(track) && !outsourced(track)),
    };
  },
}));
