import type { Source, Track } from '../types';

/**
 * Jam relay.
 *
 * A jam needs a shared channel but Anniefy is a static app with no server, so
 * this speaks the smallest useful slice of MQTT 3.1.1 over WebSocket to a
 * public relay: CONNECT, SUBSCRIBE, PUBLISH (QoS 0), PINGREQ. Any open
 * MQTT-over-WebSocket broker works, and `VITE_JAM_RELAY_URL` overrides the
 * defaults. Tabs on the same device also talk over BroadcastChannel, which
 * keeps a jam working offline and on a local network that blocks WebSockets.
 *
 * Nothing personal is published: a random code names the room and the only
 * payload is the queue (public track metadata) and a display name.
 */

export type JamRelayStatus = 'connecting' | 'live' | 'offline' | 'closed';

export interface JamState {
  code: string;
  hostName: string;
  queue: Track[];
  index: number;
  playing: boolean;
  positionMs: number;
  context: string | null;
  updatedAt: number;
}

export type JamMessage =
  | { t: 'hello'; from: string; name: string }
  | { t: 'state'; from: string; state: JamState }
  | { t: 'add'; from: string; name: string; track: Track }
  | { t: 'skip'; from: string; name: string }
  | { t: 'ping'; from: string; name: string }
  | { t: 'bye'; from: string; name: string };

export interface RelayHandlers {
  onMessage: (message: JamMessage) => void;
  onStatus: (status: JamRelayStatus) => void;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Six characters, no look-alikes, so a code survives being read out loud. */
export function newJamCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    // Older WebViews: still better than a bare Math.random() for a room code.
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = '';
  for (let i = 0; i < length; i += 1) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}

export function normalizeJamCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function jamTopic(code: string): string {
  return `anniefy/jam/v1/${normalizeJamCode(code)}`;
}

/** A relay payload is never trusted: anything above this is dropped unread. */
export const MAX_MESSAGE_BYTES = 24_000;
/** Queue length a state snapshot may carry. */
export const MAX_JAM_QUEUE = 60;

const SOURCES: ReadonlySet<string> = new Set<Source>([
  'audius',
  'deezer',
  'archive',
  'commons',
  'jamendo',
  'ccmixter',
  'local',
  'spotify',
  'youtube',
]);

function required(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function optional(value: unknown, max: number): string | null {
  return typeof value === 'string' ? value.slice(0, max) : null;
}

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** Only absolute https URLs survive: `javascript:` and `data:` never reach a DOM. */
function webUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Rebuilds a track from whatever another device sent. Unknown keys are dropped
 * and every field is bounded, so a hostile payload cannot smuggle markup, a
 * `javascript:` link, an enormous string or an unbounded number into the app.
 */
export function sanitizeTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const id = required(value.id, 200);
  const title = required(value.title, 300);
  const artist = required(value.artist, 200);
  if (!id || !title || !artist) return null;
  const audioUrl = webUrl(value.audioUrl);
  const streamKind =
    value.streamKind === 'full' || value.streamKind === 'preview' || value.streamKind === 'external'
      ? value.streamKind
      : undefined;
  return {
    id,
    source: SOURCES.has(String(value.source)) ? (value.source as Source) : 'local',
    sourceId: optional(value.sourceId, 200) ?? id,
    title,
    artist,
    artistId: optional(value.artistId, 200),
    album: optional(value.album, 200),
    albumId: optional(value.albumId, 200),
    art: webUrl(value.art),
    durationMs: bounded(value.durationMs, 0, 86_400_000, 0),
    genre: optional(value.genre, 80),
    mood: optional(value.mood, 80),
    year: optional(value.year, 8),
    license: optional(value.license, 200),
    attribution: optional(value.attribution, 200),
    permalink: webUrl(value.permalink),
    externalUrl: webUrl(value.externalUrl),
    audioUrl,
    playable: Boolean(value.playable) && Boolean(audioUrl),
    streamKind,
    popularity: typeof value.popularity === 'number' ? Math.min(1, Math.max(0, value.popularity)) : null,
  };
}

export function sanitizeJamState(raw: unknown): JamState | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const code = typeof value.code === 'string' ? normalizeJamCode(value.code) : '';
  if (code.length < 4) return null;
  const queue: Track[] = [];
  if (Array.isArray(value.queue)) {
    for (const entry of value.queue.slice(0, MAX_JAM_QUEUE)) {
      const track = sanitizeTrack(entry);
      if (track) queue.push(track);
    }
  }
  return {
    code,
    hostName: optional(value.hostName, 60) ?? '',
    queue,
    index: Math.round(bounded(value.index, -1, queue.length - 1, -1)),
    playing: Boolean(value.playing),
    positionMs: Math.round(bounded(value.positionMs, 0, 86_400_000, 0)),
    context: optional(value.context, 120),
    updatedAt: Math.round(bounded(value.updatedAt, 0, Number.MAX_SAFE_INTEGER, Date.now())) || Date.now(),
  };
}

/** Returns a clean message, or null when the frame is not one this app sends. */
export function sanitizeJamMessage(raw: unknown): JamMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const from = required(value.from, 64);
  const name = optional(value.name, 60) ?? 'Guest';
  if (!from) return null;
  const kind = value.t;
  if (kind === 'hello' || kind === 'ping' || kind === 'bye' || kind === 'skip') {
    return { t: kind, from, name };
  }
  if (kind === 'add') {
    const track = sanitizeTrack(value.track);
    return track ? { t: 'add', from, name, track } : null;
  }
  if (kind === 'state') {
    const state = sanitizeJamState(value.state);
    return state ? { t: 'state', from, state } : null;
  }
  return null;
}

const text = new TextEncoder();
const decoder = new TextDecoder();

export function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  let rest = value;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    bytes.push(byte);
  } while (rest > 0);
  return bytes;
}

export function decodeVarint(bytes: Uint8Array, offset = 0): { value: number; next: number } {
  let value = 0;
  let scale = 1;
  let index = offset;
  while (index < bytes.length) {
    const byte = bytes[index];
    index += 1;
    value += (byte & 0x7f) * scale;
    if ((byte & 0x80) === 0) return { value, next: index };
    scale *= 128;
    if (scale > 128 ** 3) break;
  }
  return { value: 0, next: index };
}

type Bytes = Uint8Array<ArrayBuffer>;

function join(parts: Uint8Array[]): Bytes {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16(value: number): Bytes {
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
}

function withLength(value: string): Bytes {
  const bytes = text.encode(value);
  return join([u16(bytes.length), bytes]);
}

export function connectPacket(clientId: string, keepAliveSeconds = 45): Bytes {
  const variable = join([
    withLength('MQTT'),
    new Uint8Array([4, 0x02]), // protocol level 4, clean session
    u16(keepAliveSeconds),
  ]);
  const payload = withLength(clientId);
  const body = join([variable, payload]);
  return join([new Uint8Array([0x10, ...encodeVarint(body.length)]), body]);
}

export function subscribePacket(topic: string, packetId = 1): Bytes {
  const body = join([u16(packetId), withLength(topic), new Uint8Array([0])]);
  return join([new Uint8Array([0x82, ...encodeVarint(body.length)]), body]);
}

export function publishPacket(topic: string, payload: Uint8Array): Bytes {
  const body = join([withLength(topic), payload]);
  return join([new Uint8Array([0x30, ...encodeVarint(body.length)]), body]);
}

export const PINGREQ: Bytes = new Uint8Array([0xc0, 0x00]);

export interface ParsedPacket {
  type: number;
  topic?: string;
  payload?: Uint8Array;
}

export function parsePacket(bytes: Uint8Array): ParsedPacket {
  if (bytes.length < 2) return { type: 0 };
  const type = bytes[0] >> 4;
  const { value: length, next } = decodeVarint(bytes, 1);
  const body = bytes.subarray(next, next + length);
  if (type === 3) {
    const topicLength = (body[0] << 8) | body[1];
    const topic = decoder.decode(body.subarray(2, 2 + topicLength));
    // Only QoS 0 is published here, but honour the packet id if a broker
    // echoes a higher QoS message back.
    const qos = (bytes[0] >> 1) & 0x03;
    const start = 2 + topicLength + (qos > 0 ? 2 : 0);
    return { type, topic, payload: body.subarray(start) };
  }
  return { type };
}

/** Splits a byte stream into whole MQTT packets, returning any partial tail. */
export function drainPackets(buffer: Uint8Array): { packets: ParsedPacket[]; rest: Uint8Array } {
  const packets: ParsedPacket[] = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const { value: length, next } = decodeVarint(buffer, offset + 1);
    const end = next + length;
    if (end > buffer.length) break;
    packets.push(parsePacket(buffer.subarray(offset, end)));
    offset = end;
  }
  return { packets, rest: buffer.subarray(offset) };
}

const BROKERS = Array.from(
  new Set(
    [
      import.meta.env.VITE_JAM_RELAY_URL as string | undefined,
      'wss://broker.hivemq.com:8884/mqtt',
      'wss://broker.emqx.io:8084/mqtt',
    ].filter((url): url is string => Boolean(url)),
  ),
);

const MAX_PENDING = 40;
/** Inbound messages a single sender may push inside one window. */
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 5000;

export class JamChannel {
  private socket: WebSocket | null = null;
  private local: BroadcastChannel | null = null;
  private topic: string;
  private clientId: string;
  private handlers: RelayHandlers;
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private pending: JamMessage[] = [];
  private timers: number[] = [];
  private retryTimer: number | undefined;
  private brokerIndex = 0;
  private attempt = 0;
  private ready = false;
  private closed = false;
  private seen = new Map<string, { count: number; resetAt: number }>();

  constructor(code: string, clientId: string, handlers: RelayHandlers) {
    this.topic = jamTopic(code);
    this.clientId = clientId;
    this.handlers = handlers;
  }

  connect(): void {
    this.closed = false;
    this.openLocalChannel();
    this.openSocket();
    this.timers.push(window.setInterval(() => this.ping(), 25_000));
  }

  send(message: JamMessage): void {
    if (this.closed) return;
    // Oversized frames are dropped here rather than flooding the broker.
    if (JSON.stringify(message).length > MAX_MESSAGE_BYTES) return;
    this.local?.postMessage(message);
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) {
      this.publish(message);
      return;
    }
    this.pending.push(message);
    if (this.pending.length > MAX_PENDING) this.pending.shift();
  }

  close(): void {
    this.closed = true;
    this.ready = false;
    this.seen.clear();
    for (const timer of this.timers) window.clearInterval(timer);
    this.timers = [];
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.local?.close();
    this.local = null;
    const socket = this.socket;
    this.socket = null;
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
    this.handlers.onStatus('closed');
  }

  private openLocalChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.local = new BroadcastChannel(this.topic);
      this.local.onmessage = (event: MessageEvent<JamMessage>) => this.deliver(event.data);
    } catch {
      this.local = null;
    }
  }

  private openSocket(): void {
    if (this.closed) return;
    const url = BROKERS[this.brokerIndex % BROKERS.length];
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.handlers.onStatus(this.attempt === 0 ? 'connecting' : 'offline');

    socket.onopen = () => {
      this.attempt = 0;
      socket.send(connectPacket(`anniefy-${this.clientId}`));
    };

    socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      if (typeof event.data === 'string') return;
      const chunk = new Uint8Array(event.data);
      // A broker frame that is absurdly large (or a stalled partial packet)
      // must not be allowed to grow the buffer without bound.
      if (chunk.length > MAX_MESSAGE_BYTES * 2 || this.buffer.length + chunk.length > MAX_MESSAGE_BYTES * 4) {
        this.buffer = new Uint8Array(0);
        return;
      }
      const merged = new Uint8Array(this.buffer.length + chunk.length);
      merged.set(this.buffer);
      merged.set(chunk, this.buffer.length);
      const { packets, rest } = drainPackets(merged);
      this.buffer = rest;
      for (const packet of packets) {
        // CONNACK: the broker accepted the session, so subscribing is legal now.
        if (packet.type === 2) {
          try {
            socket.send(subscribePacket(this.topic));
          } catch {
            // The close handler will retry on another broker.
          }
          this.ready = true;
          this.handlers.onStatus('live');
          for (const message of this.pending.splice(0)) this.publish(message);
          continue;
        }
        if (packet.type !== 3 || !packet.payload) continue;
        if (packet.payload.length > MAX_MESSAGE_BYTES) continue;
        try {
          this.deliver(JSON.parse(decoder.decode(packet.payload)));
        } catch {
          // A malformed frame from another client is not fatal.
        }
      }
    };

    socket.onerror = () => {
      this.ready = false;
      this.handlers.onStatus('offline');
    };

    socket.onclose = () => {
      this.ready = false;
      this.socket = null;
      if (this.closed) return;
      this.handlers.onStatus('offline');
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.closed) return;
    this.attempt += 1;
    this.brokerIndex = this.attempt % BROKERS.length;
    const delay = Math.min(8000, 1200 * this.attempt);
    // One retry is ever pending; a long offline stretch used to leave a
    // timeout behind on every attempt.
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      if (!this.closed) this.openSocket();
    }, delay);
  }

  private publish(message: JamMessage): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const payload = text.encode(JSON.stringify(message));
    if (payload.length > MAX_MESSAGE_BYTES) return;
    try {
      socket.send(publishPacket(this.topic, payload));
    } catch {
      // Send failures surface through onclose and the retry loop.
    }
  }

  private ping(): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(PINGREQ);
      } catch {
        // Ignore: the socket close handler takes over.
      }
    }
  }

  /** Per-sender token bucket, so one client cannot flood a room or the UI. */
  private allow(from: string): boolean {
    const now = Date.now();
    if (this.seen.size > 200) this.seen.clear();
    const entry = this.seen.get(from);
    if (!entry || entry.resetAt <= now) {
      this.seen.set(from, { count: 1, resetAt: now + RATE_WINDOW_MS });
      return true;
    }
    if (entry.count >= RATE_LIMIT) return false;
    entry.count += 1;
    return true;
  }

  private deliver(raw: unknown): void {
    const message = sanitizeJamMessage(raw);
    if (!message || message.from === this.clientId) return;
    if (!this.allow(message.from)) return;
    this.handlers.onMessage(message);
  }
}
