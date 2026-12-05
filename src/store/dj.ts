import { create } from 'zustand';
import type { Track } from '../types';
import { player, type PlayerSnapshot } from '../lib/audio';
import { buildIntro, buildOpening, buildSources, planDjQueue, type DjSource } from '../lib/dj';
import { speak, speechAvailable, type SpeechHandle } from '../lib/speech';
import { useApp } from './app';

export interface DjLine {
  id: string;
  text: string;
  at: number;
  track: Track | null;
}

interface Prefs {
  voiceOn: boolean;
  voiceUri: string | null;
}

interface DjStore extends Prefs {
  enabled: boolean;
  speaking: boolean;
  line: string | null;
  lineTrack: Track | null;
  history: DjLine[];
  sourceId: string;
  sourceLabel: string;
  start: (sourceId: string) => void;
  /** Starts a set from any tracks — search results, an artist, a queue. */
  startTracks: (tracks: Track[], label: string) => void;
  stop: () => void;
  toggle: (sourceId: string) => void;
  skipLine: () => void;
  setVoiceOn: (on: boolean) => void;
  setVoiceUri: (uri: string | null) => void;
  say: (text: string, track?: Track | null) => void;
}

const PREFS_KEY = 'anniefy.dj.v1';

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { voiceOn: true, voiceUri: null };
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      voiceOn: parsed.voiceOn !== false,
      voiceUri: typeof parsed.voiceUri === 'string' ? parsed.voiceUri : null,
    };
  } catch {
    return { voiceOn: true, voiceUri: null };
  }
}

function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* Private mode: the setting simply does not persist. */
  }
}

let handle: SpeechHandle | null = null;
let session: DjSource | null = null;
let previousTrack: Track | null = null;
let lastTrackId: string | null = null;
let introduced = new Set<string>();
let ducked = false;
let baseVolume = 0.8;
let rampTimer: number | undefined;
let hideTimer: number | undefined;
let extendingUntil = 0;

/** Ramps instead of jumping, so the music slides under the voice. */
function setVolumeSmooth(target: number): void {
  if (typeof window === 'undefined') {
    player.setVolume(target);
    return;
  }
  if (rampTimer !== undefined) window.clearInterval(rampTimer);
  const start = player.snapshot().volume;
  const steps = 6;
  let step = 0;
  rampTimer = window.setInterval(() => {
    step += 1;
    if (step >= steps) {
      window.clearInterval(rampTimer);
      rampTimer = undefined;
      player.setVolume(target);
      return;
    }
    player.setVolume(start + ((target - start) * step) / steps);
  }, 90);
}

function duck(): void {
  if (ducked) return;
  baseVolume = player.snapshot().volume;
  ducked = true;
  if (baseVolume > 0.24) setVolumeSmooth(0.18);
}

function unduck(): void {
  if (!ducked) return;
  ducked = false;
  setVolumeSmooth(baseVolume);
}

function begin(source: DjSource): void {
  const lib = useApp.getState().lib;
  const queue = planDjQueue(source.tracks, lib);
  if (queue.length === 0) {
    useApp.getState().notify('Nothing in there can stream here yet.');
    return;
  }

  useDj.getState().skipLine();
  session = source;
  previousTrack = null;
  lastTrackId = null;
  introduced = new Set([queue[0].id]);
  useDj.setState({ enabled: true, sourceId: source.id, sourceLabel: source.label, history: [] });

  // Speak before the audio starts: the tap that starts the DJ also unlocks
  // speech on browsers that only allow voices after a gesture.
  useDj.getState().say(buildOpening({ sourceLabel: source.label, first: queue[0] }), queue[0]);
  useApp.getState().recordPlay(queue[0]);
  player.playQueue(queue, 0, `DJ · ${source.label}`);
}

export const useDj = create<DjStore>((set, get) => ({
  ...loadPrefs(),
  enabled: false,
  speaking: false,
  line: null,
  lineTrack: null,
  history: [],
  sourceId: '',
  sourceLabel: '',

  start: (sourceId) => {
    const lib = useApp.getState().lib;
    const sources = buildSources(lib);
    const source = sources.find((entry) => entry.id === sourceId) ?? sources[0];
    if (!source) {
      useApp.getState().notify('The DJ needs music first — play a track or add a playlist.');
      return;
    }
    begin(source);
  },

  startTracks: (tracks, label) => {
    begin({
      id: `dj:${Date.now()}`,
      label,
      detail: `${tracks.length} songs`,
      cover: tracks.find((track) => track.art)?.art ?? null,
      tracks,
    });
  },

  stop: () => {
    handle?.cancel();
    handle = null;
    if (hideTimer) window.clearTimeout(hideTimer);
    unduck();
    // Stopping the DJ stops the set it was hosting: leaving the music running
    // would mean songs keep playing with nobody on air.
    player.pause();
    session = null;
    previousTrack = null;
    introduced = new Set();
    lastTrackId = null;
    set({ enabled: false, speaking: false, line: null, lineTrack: null });
  },

  toggle: (sourceId) => {
    if (get().enabled) get().stop();
    else get().start(sourceId);
  },

  skipLine: () => {
    handle?.cancel();
    handle = null;
    if (hideTimer) window.clearTimeout(hideTimer);
    set({ speaking: false, line: null, lineTrack: null });
    unduck();
  },

  setVoiceOn: (on) => {
    savePrefs({ voiceOn: on, voiceUri: get().voiceUri });
    if (!on) get().skipLine();
    set({ voiceOn: on });
  },

  setVoiceUri: (uri) => {
    savePrefs({ voiceOn: get().voiceOn, voiceUri: uri });
    set({ voiceUri: uri });
  },

  say: (text, track = null) => {
    const line = text.trim();
    if (!line) return;
    handle?.cancel();
    handle = null;
    if (hideTimer) window.clearTimeout(hideTimer);

    const canSpeak = get().voiceOn && speechAvailable();
    set({
      line,
      lineTrack: track,
      speaking: canSpeak,
      history: [
        { id: `dj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: line, at: Date.now(), track },
        ...get().history,
      ].slice(0, 12),
    });

    if (!canSpeak) {
      hideTimer = window.setTimeout(() => {
        if (!get().speaking) set({ line: null, lineTrack: null });
      }, 6000);
      return;
    }

    duck();
    handle = speak(line, {
      voiceUri: get().voiceUri,
      onEnd: () => {
        handle = null;
        unduck();
        set({ speaking: false });
        hideTimer = window.setTimeout(() => {
          if (!get().speaking) set({ line: null, lineTrack: null });
        }, 3200);
      },
    });
  },
}));

function onPlayerSnapshot(snapshot: PlayerSnapshot): void {
  const dj = useDj.getState();
  if (!dj.enabled) return;
  const current = snapshot.current;
  if (!current) return;

  if (current.id !== lastTrackId) {
    const alreadyAnnounced = introduced.has(current.id);
    introduced.delete(current.id);
    const intro = alreadyAnnounced
      ? null
      : buildIntro({
          track: current,
          previous: previousTrack,
          sourceLabel: dj.sourceLabel,
          lib: useApp.getState().lib,
        });
    previousTrack = current;
    lastTrackId = current.id;
    if (intro && snapshot.playing) {
      dj.say(intro, current);
      useApp.getState().recordPlay(current);
    }
  }

  // Two songs from the end, top the set back up from the same source so the
  // DJ keeps going instead of stopping mid-mood.
  const remaining = snapshot.queue.length - snapshot.index - 1;
  if (session && remaining <= 2 && Date.now() > extendingUntil) {
    extendingUntil = Date.now() + 1500;
    const queued = new Set(snapshot.queue.map((track) => track.id));
    const additions = planDjQueue(session.tracks, useApp.getState().lib, Math.random, 24)
      .filter((track) => !queued.has(track.id))
      .slice(0, 3)
      .reverse();
    for (const track of additions) player.enqueue(track);
  }
}

player.subscribe(onPlayerSnapshot);
