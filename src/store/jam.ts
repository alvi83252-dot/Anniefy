import { create } from 'zustand';
import type { Track } from '../types';
import { player } from '../lib/audio';
import { randomId } from '../lib/auth';
import {
  JamChannel,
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

let channel: JamChannel | null = null;
let heartbeat: number | undefined;
let unsubscribePlayer: (() => void) | null = null;
let lastSignature = '';

function displayName(): string {
  return useApp.getState().user?.name ?? 'Guest';
}

function hostState(code: string, hostName: string): JamState {
  const snapshot = player.snapshot();
  return {
    code,
    hostName,
    queue: snapshot.queue.slice(0, 150),
    index: snapshot.index,
    playing: snapshot.playing,
    positionMs: Math.round(snapshot.progressMs),
    context: snapshot.context,
    updatedAt: Date.now(),
  };
}

/**
 * Guests only need the queue, the current index and whether it is playing, so a
 * full snapshot is sent when one of those changes — not on every position tick.
 */
function publishHostState(force = false): void {
  const { role, code, hostName } = useJam.getState();
  if (role !== 'host' || !code) return;
  const snapshot = player.snapshot();
  const signature = `${snapshot.queue.map((track) => track.id).join('|')}#${snapshot.index}#${snapshot.playing ? 1 : 0}`;
  if (!force && signature === lastSignature) return;
  lastSignature = signature;
  channel?.send({ t: 'state', from: clientId, state: hostState(code, hostName) });
}

function prunePeers(): void {
  const cutoff = Date.now() - 20_000;
  for (const [id, peer] of peers) if (peer.at < cutoff) peers.delete(id);
}

function onHostMessage(message: JamMessage): void {
  if (message.from) peers.set(message.from, { name: 'name' in message ? message.name : 'Guest', at: Date.now() });
  if (message.t === 'hello') {
    publishHostState(true);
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
    publishHostState(true);
    return;
  }
  if (message.t === 'skip') {
    player.next();
    publishHostState(true);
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
  unsubscribePlayer?.();
  unsubscribePlayer = null;
  peers.clear();
  lastSignature = '';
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
      onStatus: (status) => useJam.setState({ status }),
    });
    set({ role: 'host', code, hostName, status: 'connecting', peers: 0, state: hostState(code, hostName) });
    channel.connect();
    unsubscribePlayer = player.subscribe(() => publishHostState());
    heartbeat = window.setInterval(() => {
      if (get().role !== 'host') return;
      channel?.send({ t: 'ping', from: clientId, name: hostName });
      prunePeers();
      set({ peers: peers.size });
    }, 5000);
    publishHostState(true);
    return code;
  },

  join: (value) => {
    const code = normalizeJamCode(value);
    if (code.length < 4) {
      useApp.getState().notify('That jam code looks too short.');
      return;
    }
    get().leave();

    channel = new JamChannel(code, clientId, {
      onMessage: onGuestMessage,
      onStatus: (status) => useJam.setState({ status }),
    });
    set({ role: 'guest', code, status: 'connecting', state: null, hostName: '', peers: 0 });
    channel.connect();

    const hello = () => channel?.send({ t: 'hello', from: clientId, name: displayName() });
    hello();
    heartbeat = window.setInterval(() => {
      if (get().role !== 'guest') return;
      hello();
    }, 6000);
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
