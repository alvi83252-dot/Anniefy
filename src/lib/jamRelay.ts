import type { Track } from '../types';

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
  let code = '';
  for (let i = 0; i < length; i += 1) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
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

export class JamChannel {
  private socket: WebSocket | null = null;
  private local: BroadcastChannel | null = null;
  private topic: string;
  private clientId: string;
  private handlers: RelayHandlers;
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private pending: JamMessage[] = [];
  private timers: number[] = [];
  private brokerIndex = 0;
  private attempt = 0;
  private ready = false;
  private closed = false;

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
    for (const timer of this.timers) window.clearInterval(timer);
    this.timers = [];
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
        try {
          const message = JSON.parse(decoder.decode(packet.payload)) as JamMessage;
          this.deliver(message);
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
    this.timers.push(
      window.setTimeout(() => {
        if (!this.closed) this.openSocket();
      }, delay),
    );
  }

  private publish(message: JamMessage): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(publishPacket(this.topic, text.encode(JSON.stringify(message))));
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

  private deliver(message: JamMessage): void {
    if (!message || typeof message !== 'object' || message.from === this.clientId) return;
    this.handlers.onMessage(message);
  }
}
