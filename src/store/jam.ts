import { create } from 'zustand';
import type { Track } from '../types';
import { player } from '../lib/audio';
import { randomId } from '../lib/auth';
import {
  JamChannel,
  MAX_JAM_QUEUE,
  newJamCode,
  normalizeJamCode,
  type JamMessage,
  type JamRelayStatus,
  type JamState,
} from '../lib/jamRelay';
import { useApp } from './app';

export type JamRole = 'host' | 'guest';

interface JamStore {
  role: JamRole | null;
  code: string | null;
  status: JamRelayStatus;
  hostName: string;
  peers: number;
  state: JamState | null;
  start: () => string;
  join: (code: string) => void;
  leave: () => void;
  queueTrack: (track: Track) => void;
  skip: () => void;
}

const clientId = randomId('jam_');
const peers = new Map<string, { name: string; at: number }>();

/**
 * A jam is a heartbeat, not a stream: the host sends a queue snapshot only when
 * the queue, the index or play/pause actually change, and answers a guest's
 * hello at most every few seconds. Phones on mobile data used to pull the whole
 * queue every six seconds; nothing here repeats on a timer.
 */
const GUEST_HEARTBEAT_MS = 25_000;
const HOST_PING_MS = 20_000;
const SNAPSHOT_GAP_MS = 1_200;
const HELLO_REPLY_GAP_MS = 8_000;
const MAX_PEERS = 60;

let channel: JamChannel | null = null;
let heartbeat: number | undefined;
let publishTimer: number | undefined;
let unsubscribePlayer: (() => void) | null = null;
let lastQueue: Track[] | null = null;
let lastIndex = -2;
let lastPlaying: boolean | null = null;
let lastSnapshotAt = 0;

function displayName(): string {
  return useApp.getState().user?.name ?? 'Guest';
}

/**
 * Guests only draw the queue and the now-playing line, so a snapshot carries
 * display fields only — never stream URLs, licences or permalinks.
 */
function relayTrack(track: Track): Track {
  return {
    id: track.id,
    source: track.source,
    sourceId: track.sourceId,
    title: track.title,
    artist: track.artist,
    artistId: null,
    album: track.album,
    albumId: null,
    art: track.art,
    durationMs: track.durationMs,
    genre: null,
    mood: null,
    year: null,
    license: null,
    attribution: null,
    permalink: null,
    externalUrl: null,
    audioUrl: null,
    playable: false,
    popularity: null,
  };
}

function hostState(code: string, hostName: string): JamState {
  const snapshot = player.snapshot();
  // A long host queue is sent as a window that always starts at the current
  // song, so a guest's "now playing" stays correct and the payload stays small.
  const start = snapshot.index >= MAX_JAM_QUEUE ? snapshot.index : 0;
  const window = snapshot.queue.slice(start, start + MAX_JAM_QUEUE);
  return {
    code,
    hostName,
    queue: window.map(relayTrack),
    index: Math.max(-1, snapshot.index - start),
    playing: snapshot.playing,
    positionMs: Math.round(snapshot.progressMs),
    context: snapshot.context,
    updatedAt: Date.now(),
  };
}

function sendSnapshot(force: boolean): void {
  const { role, code, hostName } = useJam.getState();
  if (role !== 'host' || !code) return;
  const snapshot = player.snapshot();
  const changed =
    snapshot.queue !== lastQueue || snapshot.index !== lastIndex || snapshot.playing !== lastPlaying;

  // The audio engine ticks four times a second; without this guard every tick
  // would rebuild and resend the whole queue.
  if (!force && !changed) return;

  lastQueue = snapshot.queue;
  lastIndex = snapshot.index;
  lastPlaying = snapshot.playing;

  const publish = () => {
    publishTimer = undefined;
    lastSnapshotAt = Date.now();
    channel?.send({ t: 'state', from: clientId, state: hostState(code, hostName) });
  };

  const wait = SNAPSHOT_GAP_MS - (Date.now() - lastSnapshotAt);
  if (wait > 0 && !force) {
    if (publishTimer) window.clearTimeout(publishTimer);
    publishTimer = window.setTimeout(publish, wait);
    return;
  }
  if (publishTimer) window.clearTimeout(publishTimer);
  publish();
}

function prunePeers(): void {
  const cutoff = Date.now() - 45_000;
  for (const [id, peer] of peers) if (peer.at < cutoff) peers.delete(id);
  if (peers.size > MAX_PEERS) peers.clear();
}

function onHostMessage(message: JamMessage): void {
  prunePeers();
  peers.set(message.from, {
    name: 'name' in message ? message.name : 'Guest',
    at: Date.now(),
  });
  useJam.setState({ peers: peers.size });

  if (message.t === 'hello') {
    // Several phones in a room each say hello; answering every one of them
    // used to broadcast the queue to everybody over and over.
    if (Date.now() - lastSnapshotAt < HELLO_REPLY_GAP_MS) return;
    sendSnapshot(true);
    return;
  }
  if (message.t === 'add') {
    const track = message.track;
    if (!track?.playable || !track.audioUrl) {
      useApp.getState().notify(`“${track?.title ?? 'That track'}” cannot stream here, so it stayed out of the jam.`);
      return;
    }
    player.enqueueLast(track);
    useApp.getState().notify(`${message.name} added “${track.title}”`);
    sendSnapshot(true);
    return;
  }
  if (message.t === 'skip') {
    player.next();
    sendSnapshot(true);
  }
}

function onGuestMessage(message: JamMessage): void {
  if (message.t === 'state') {
    useJam.setState({ state: message.state, hostName: message.state.hostName, status: 'live' });
    return;
  }
  if (message.t === 'bye') {
    useJam.setState({ state: null, hostName: '', status: 'offline' });
    useApp.getState().notify('The host ended the jam.');
  }
}

function stopTransport(): void {
  if (heartbeat) window.clearInterval(heartbeat);
  heartbeat = undefined;
  if (publishTimer) window.clearTimeout(publishTimer);
  publishTimer = undefined;
  unsubscribePlayer?.();
  unsubscribePlayer = null;
  peers.clear();
  lastQueue = null;
  lastIndex = -2;
  lastPlaying = null;
  lastSnapshotAt = 0;
  const current = channel;
  channel = null;
  current?.close();
}

export const useJam = create<JamStore>((set, get) => ({
  role: null,
  code: null,
  status: 'closed',
  hostName: '',
  peers: 0,
  state: null,

  start: () => {
    const existing = get();
    if (existing.role === 'host' && existing.code) return existing.code;
    get().leave();

    const code = newJamCode();
    const hostName = useApp.getState().user?.name ?? 'Your host';
    channel = new JamChannel(code, clientId, {
      onMessage: onHostMessage,
      onStatus: (status) => {
        useJam.setState({ status });
        // A fresh connection means every guest has to be told the queue again.
        if (status === 'live') sendSnapshot(true);
      },
    });
    set({ role: 'host', code, hostName, status: 'connecting', peers: 0, state: hostState(code, hostName) });
    channel.connect();
    unsubscribePlayer = player.subscribe(() => sendSnapshot(false));
    heartbeat = window.setInterval(() => {
      if (get().role !== 'host') return;
      channel?.send({ t: 'ping', from: clientId, name: hostName });
      prunePeers();
      set({ peers: peers.size });
    }, HOST_PING_MS);
    return code;
  },

  join: (value) => {
    const code = normalizeJamCode(value);
    if (code.length < 4) {
      useApp.getState().notify('That jam code looks too short.');
      return;
    }
    get().leave();

    const hello = () => channel?.send({ t: 'hello', from: clientId, name: displayName() });

    channel = new JamChannel(code, clientId, {
      onMessage: onGuestMessage,
      onStatus: (status) => {
        useJam.setState({ status });
        // Reconnecting (or arriving) asks the host for the current queue once.
        if (status === 'live' && useJam.getState().role === 'guest') hello();
      },
    });
    set({ role: 'guest', code, status: 'connecting', state: null, hostName: '', peers: 0 });
    channel.connect();

    hello();
    heartbeat = window.setInterval(() => {
      if (get().role !== 'guest') return;
      hello();
    }, GUEST_HEARTBEAT_MS);
  },

  leave: () => {
    const { role, code } = get();
    if (role && code) channel?.send({ t: 'bye', from: clientId, name: displayName() });
    stopTransport();
    set({ role: null, code: null, status: 'closed', state: null, hostName: '', peers: 0 });
  },

  queueTrack: (track) => {
    const { role } = get();
    if (role === 'guest') {
      if (!track.playable) {
        useApp.getState().notify('That track cannot stream here, so the jam cannot play it.');
        return;
      }
      channel?.send({ t: 'add', from: clientId, name: displayName(), track });
      useApp.getState().notify(`“${track.title}” sent to the jam`);
      return;
    }
    player.enqueueLast(track);
    useApp.getState().notify('Added to queue');
  },

  skip: () => {
    const { role } = get();
    if (role === 'guest') {
      channel?.send({ t: 'skip', from: clientId, name: displayName() });
      return;
    }
    player.next();
  },
}));
