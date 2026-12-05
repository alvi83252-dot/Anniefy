import { describe, expect, it } from 'vitest';
import {
  connectPacket,
  decodeVarint,
  drainPackets,
  encodeVarint,
  jamTopic,
  newJamCode,
  normalizeJamCode,
  parsePacket,
  publishPacket,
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
