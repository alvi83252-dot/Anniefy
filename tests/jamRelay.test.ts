import { describe, expect, it } from 'vitest';
import {
  MAX_JAM_QUEUE,
  connectPacket,
  decodeVarint,
  drainPackets,
  encodeVarint,
  jamTopic,
  newJamCode,
  normalizeJamCode,
  parsePacket,
  publishPacket,
  sanitizeJamMessage,
  sanitizeTrack,
  subscribePacket,
} from '../src/lib/jamRelay';

describe('jam codes', () => {
  it('makes six unambiguous characters', () => {
    for (let i = 0; i < 50; i += 1) {
      const code = newJamCode();
      expect(code).toHaveLength(6);
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    }
  });

  it('normalises a code typed by hand', () => {
    expect(normalizeJamCode(' ab-c 12!')).toBe('ABC12');
    expect(jamTopic('ab12cd')).toBe('anniefy/jam/v1/AB12CD');
  });
});

const baseTrack = {
  id: 'audius:1',
  source: 'audius',
  sourceId: '1',
  title: 'Song',
  artist: 'Artist',
  art: 'https://example.com/art.jpg',
  audioUrl: 'https://example.com/song.mp3',
  durationMs: 1000,
  playable: true,
};

describe('relay payloads are untrusted', () => {
  it('drops javascript and data URLs from a track', () => {
    const track = sanitizeTrack({
      ...baseTrack,
      art: 'javascript:alert(1)',
      permalink: 'data:text/html,<script>alert(1)</script>',
      audioUrl: 'javascript:alert(1)',
    });
    expect(track?.art).toBeNull();
    expect(track?.permalink).toBeNull();
    expect(track?.audioUrl).toBeNull();
    // A track with no playable URL must not claim to be streamable.
    expect(track?.playable).toBe(false);
  });

  it('bounds strings and rejects tracks without a title', () => {
    expect(sanitizeTrack({ ...baseTrack, title: '' })).toBeNull();
    expect(sanitizeTrack({ ...baseTrack, title: 'x'.repeat(400) })).toBeNull();
    const track = sanitizeTrack({ ...baseTrack, artist: 'a'.repeat(500) });
    expect(track).toBeNull();
  });

  it('caps the queue a state frame may carry', () => {
    const queue = Array.from({ length: MAX_JAM_QUEUE + 40 }, (_, index) => ({
      ...baseTrack,
      id: `audius:${index}`,
    }));
    const message = sanitizeJamMessage({
      t: 'state',
      from: 'jam_1',
      state: { code: 'ABC123', hostName: 'Ann', queue, index: 0, playing: true },
    });
    expect(message?.t).toBe('state');
    if (message?.t === 'state') {
      expect(message.state.queue).toHaveLength(MAX_JAM_QUEUE);
      expect(message.state.code).toBe('ABC123');
    }
  });

  it('ignores messages it does not know', () => {
    expect(sanitizeJamMessage({ t: 'eval', from: 'jam_1', payload: 'x' })).toBeNull();
    expect(sanitizeJamMessage({ t: 'hello' })).toBeNull();
    expect(sanitizeJamMessage({ t: 'hello', from: 'jam_1', name: 'Ann' })).toEqual({
      t: 'hello',
      from: 'jam_1',
      name: 'Ann',
    });
  });
});

describe('mqtt packets', () => {
  it('round-trips the remaining-length varint', () => {
    for (const value of [0, 1, 127, 128, 300, 16_384, 2_000_000]) {
      const encoded = new Uint8Array(encodeVarint(value));
      const decoded = decodeVarint(encoded, 0);
      expect(decoded.value).toBe(value);
      expect(decoded.next).toBe(encoded.length);
    }
  });

  it('builds a CONNECT for the relay', () => {
    const packet = connectPacket('anniefy-jam_1');
    expect(packet[0]).toBe(0x10);
    const body = packet.subarray(decodeVarint(packet, 1).next);
    expect(new TextDecoder().decode(body.subarray(0, 6))).toBe('\u0000\u0004MQTT');
  });

  it('carries a published message back out', () => {
    const payload = new TextEncoder().encode(JSON.stringify({ t: 'hello', from: 'a', name: 'Ann' }));
    const packet = publishPacket('anniefy/jam/v1/ABC123', payload);
    const parsed = parsePacket(packet);
    expect(parsed.type).toBe(3);
    expect(parsed.topic).toBe('anniefy/jam/v1/ABC123');
    expect(new TextDecoder().decode(parsed.payload)).toBe(
      JSON.stringify({ t: 'hello', from: 'a', name: 'Ann' }),
    );
  });

  it('subscribes at QoS 0', () => {
    const packet = subscribePacket('anniefy/jam/v1/ABC123');
    expect(packet[0]).toBe(0x82);
    expect(packet[packet.length - 1]).toBe(0);
  });

  it('splits a stream that holds two packets plus a partial third', () => {
    const one = publishPacket('topic', new TextEncoder().encode('{"a":1}'));
    const two = publishPacket('topic', new TextEncoder().encode('{"b":2}'));
    const merged = new Uint8Array(one.length + two.length + 3);
    merged.set(one);
    merged.set(two, one.length);
    merged.set(one.subarray(0, 3), one.length + two.length);

    const { packets, rest } = drainPackets(merged);
    expect(packets).toHaveLength(2);
    expect(new TextDecoder().decode(packets[1].payload)).toBe('{"b":2}');
    expect(rest).toHaveLength(3);
  });
});
