import { describe, expect, it } from 'vitest';
import { encodeWav, frameLevels, noiseFloor, pickWindow } from '../src/lib/voiceSample';

describe('WAV encoding', () => {
  it('writes a 44-byte header plus 16-bit mono samples', async () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const blob = encodeWav(samples, 22050);
    expect(blob.type).toBe('audio/wav');

    const bytes = new DataView(await blob.arrayBuffer());
    expect(blob.size).toBe(44 + samples.length * 2);
    const tag = (offset: number) =>
      String.fromCharCode(
        bytes.getUint8(offset),
        bytes.getUint8(offset + 1),
        bytes.getUint8(offset + 2),
        bytes.getUint8(offset + 3),
      );
    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(tag(36)).toBe('data');
    expect(bytes.getUint16(22, true)).toBe(1); // mono
    expect(bytes.getUint32(24, true)).toBe(22050);
    expect(bytes.getUint16(34, true)).toBe(16);
    expect(bytes.getInt16(44 + 3 * 2, true)).toBe(0x7fff);
  });
});

describe('finding the speech', () => {
  it('measures level per frame', () => {
    const samples = new Float32Array(1000).fill(0.5);
    const levels = frameLevels(samples, 1000, 0.05);
    expect(levels).toHaveLength(20);
    expect(levels[0]).toBeCloseTo(0.5, 5);
  });

  it('takes the quiet tenth as the room floor', () => {
    expect(noiseFloor([0, 0, 0.02, 0.4, 0.5, 0.6])).toBe(0);
    expect(noiseFloor([])).toBe(0);
  });

  it('keeps the window where the talking is', () => {
    // 60 frames, speech only between 30 and 40.
    const levels = Array.from({ length: 60 }, (_, index) => (index >= 30 && index < 40 ? 0.2 : 0.001));
    const { start } = pickWindow(levels, 1, 8, 0.001);
    expect(start).toBeGreaterThanOrEqual(29);
    expect(start).toBeLessThanOrEqual(33);
  });

  it('keeps everything when the clip is shorter than the target', () => {
    expect(pickWindow([0.2, 0.2], 1, 45, 0.001)).toEqual({ start: 0, end: 2 });
  });
});
