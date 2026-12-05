import { create } from 'zustand';
import type { Track } from '../types';
import { player, type PlayerSnapshot } from '../lib/audio';
import {
  buildOpening,
  buildSources,
  buildWelcome,
  composeTrackLine,
  planDjQueue,
  type AnnouncementKind,
  type AnnouncementPrefs,
  type DjFrequency,
  type DjSource,
} from '../lib/dj';
import { speak, voiceReady, type SpeechHandle } from '../lib/speech';
import { useApp } from './app';

export interface DjLine {
  id: string;
  text: string;
  at: number;
  track: Track | null;
  kind?: AnnouncementKind;
}

interface Prefs {
  voiceOn: boolean;
  voiceUri: string | null;
  /** How often the DJ talks. */
  frequency: DjFrequency;
  /** 0–1, applied to the voice only — the music's level is the listener's. */
  speechVolume: number;
  announce: AnnouncementPrefs;
}

const DEFAULT_ANNOUNCE: AnnouncementPrefs = {
  welcome: true,
  intros: true,
  updates: true,
  recommendations: true,
  playlists: true,
};

interface DjStore extends Prefs {
  enabled: boolean;
  speaking: boolean;
  line: string | null;
  lineTrack: Track | null;
  lastLine: { text: string; track: Track | null } | null;
  history: DjLine[];
  sourceId: string;
  sourceLabel: string;
  start: (sourceId: string) => void;
  /** Starts a set from any tracks — search results, an artist, a queue. */
  startTracks: (tracks: Track[], label: string) => void;
  stop: () => void;
  toggle: (sourceId: string) => void;
  skipLine: () => void;
  /** Says the last line again, after a skip or a missed moment. */
  replay: () => void;
  /** Says hello once when the app opens, if the listener allows it. */
  welcome: () => void;
  setVoiceOn: (on: boolean) => void;
  setVoiceUri: (uri: string | null) => void;
  setFrequency: (frequency: DjFrequency) => void;
  setSpeechVolume: (volume: number) => void;
  setAnnounce: (kind: keyof AnnouncementPrefs, on: boolean) => void;
  say: (text: string, track?: Track | null, kind?: AnnouncementKind) => void;
}

const PREFS_KEY = 'anniefy.dj.v1';

function cleanFrequency(value: unknown): DjFrequency {
  return value === 'quiet' || value === 'chatty' ? value : 'balanced';
}

function cleanAnnounce(value: unknown): AnnouncementPrefs {
  if (!value || typeof value !== 'object') return { ...DEFAULT_ANNOUNCE };
  const record = value as Record<string, unknown>;
  return {
    welcome: record.welcome !== false,
    intros: record.intros !== false,
    updates: record.updates !== false,
    recommendations: record.recommendations !== false,
    playlists: record.playlists !== false,
  };
}

function loadPrefs(): Prefs {
  const fallback: Prefs = {
    voiceOn: true,
    voiceUri: null,
    frequency: 'balanced',
    speechVolume: 0.9,
    announce: { ...DEFAULT_ANNOUNCE },
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      voiceOn: parsed.voiceOn !== false,
      voiceUri: typeof parsed.voiceUri === 'string' ? parsed.voiceUri : null,
      frequency: cleanFrequency(parsed.frequency),
      speechVolume:
        typeof parsed.speechVolume === 'number' && Number.isFinite(parsed.speechVolume)
          ? Math.min(1, Math.max(0, parsed.speechVolume))
          : 0.9,
      announce: cleanAnnounce(parsed.announce),
    };
  } catch {
    return fallback;
  }
}

function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* Private mode: the setting simply does not persist. */
  }
}

function currentPrefs(state: DjStore): Prefs {
  return {
    voiceOn: state.voiceOn,
    voiceUri: state.voiceUri,
    frequency: state.frequency,
    speechVolume: state.speechVolume,
    announce: state.announce,
  };
}

let handle: SpeechHandle | null = null;
let session: DjSource | null = null;
let previousTrack: Track | null = null;
let lastTrackId: string | null = null;
let introduced = new Set<string>();
let spokenCount = 0;
let lastSpokeAt = 0;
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

/**
 * Ducks the music under the voice, but never to silence: at 18% the song is
 * still recognisably playing, which is what a real station does.
 */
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

function clearCaptionSoon(): void {
  if (hideTimer) window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (!useDj.getState().speaking) useDj.setState({ line: null, lineTrack: null });
  }, 3200);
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
  spokenCount = 0;
  useDj.setState({ enabled: true, sourceId: source.id, sourceLabel: source.label, history: [] });

  // Speak before the audio starts: the tap that starts the DJ also unlocks
  // speech on browsers that only allow voices after a gesture.
  if (useDj.getState().announce.playlists) {
    useDj.getState().say(buildOpening({ sourceLabel: source.label, first: queue[0] }), queue[0], 'playlist');
  }
  useApp.getState().recordPlay(queue[0]);
  player.playQueue(queue, 0, `DJ · ${source.label}`);
}

export const useDj = create<DjStore>((set, get) => ({
  ...loadPrefs(),
  enabled: false,
  speaking: false,
  line: null,
  lineTrack: null,
  lastLine: null,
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
    spokenCount = 0;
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

  replay: () => {
    const last = get().lastLine;
    if (!last) return;
    get().say(last.text, last.track);
  },

  welcome: () => {
    const state = get();
    if (!state.voiceOn || !state.announce.welcome || !voiceReady()) return;
    if (state.speaking) return;
    const now = Date.now();
    if (now - lastSpokeAt < 3000) return;
    state.say(buildWelcome(), null, 'welcome');
  },

  setVoiceOn: (on) => {
    savePrefs({ ...currentPrefs(get()), voiceOn: on });
    if (!on) get().skipLine();
    set({ voiceOn: on });
  },

  setVoiceUri: (uri) => {
    savePrefs({ ...currentPrefs(get()), voiceUri: uri });
    set({ voiceUri: uri });
  },

  setFrequency: (frequency) => {
    savePrefs({ ...currentPrefs(get()), frequency });
    set({ frequency });
  },

  setSpeechVolume: (volume) => {
    const clamped = Math.min(1, Math.max(0, volume));
    savePrefs({ ...currentPrefs(get()), speechVolume: clamped });
    set({ speechVolume: clamped });
  },

  setAnnounce: (kind, on) => {
    const announce = { ...get().announce, [kind]: on };
    savePrefs({ ...currentPrefs(get()), announce });
    set({ announce });
  },

  say: (text, track = null, kind = 'intro') => {
    const line = text.trim();
    if (!line) return;
    const state = get();
    handle?.cancel();
    handle = null;
    if (hideTimer) window.clearTimeout(hideTimer);

    // With the voice off the show carries on as captions: the lines are still
    // shown, so nothing is lost when someone is listening to something else.
    const canSpeak = state.voiceOn && voiceReady();
    lastSpokeAt = Date.now();
    set({
      line,
      lineTrack: track,
      lastLine: { text: line, track },
      speaking: canSpeak,
      history: [
        { id: `dj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: line, at: Date.now(), track, kind },
        ...state.history,
      ].slice(0, 12),
    });

    if (!canSpeak) {
      clearCaptionSoon();
      return;
    }

    duck();
    handle = speak(line, {
      voiceUri: state.voiceUri,
      volume: state.speechVolume,
      onEnd: () => {
        handle = null;
        unduck();
        set({ speaking: false });
        clearCaptionSoon();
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
    const previous = previousTrack;
    lastTrackId = current.id;
    previousTrack = current;

    if (!alreadyAnnounced && snapshot.playing) {
      spokenCount += 1;
      const next = snapshot.queue[snapshot.index + 1] ?? null;
      const composed = composeTrackLine({
        track: current,
        previous,
        next,
        sourceLabel: dj.sourceLabel,
        lib: useApp.getState().lib,
        frequency: dj.frequency,
        spokenCount,
        allow: {
          intros: dj.announce.intros,
          updates: dj.announce.updates,
          recommendations: dj.announce.recommendations,
        },
      });
      if (composed) dj.say(composed.text, current, composed.kind);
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
