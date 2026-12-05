import { describe, expect, it } from 'vitest';
import { encodeWav, frameLevels, mergeVoiceSamples, noiseFloor, pickWindow, wavSamples } from '../src/lib/voiceSample';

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

describe('joining two takes of one voice', () => {
  const clip = (value: number) => {
    const samples = new Float32Array(11_025).fill(value); // half a second at 22050 Hz
    return { wav: encodeWav(samples, 22050), seconds: 0.5, speechRatio: 0.8, peakDb: -1.5, note: 'clip' };
  };

  it('reads back what it wrote', async () => {
    const samples = await wavSamples(encodeWav(new Float32Array([0, 0.5, -0.5]), 22050));
    // 16-bit PCM quantises, so compare within one step rather than exactly.
    expect(samples.length).toBe(3);
    expect(samples[0]).toBe(0);
    expect(samples[1]).toBeCloseTo(0.5, 4);
    expect(samples[2]).toBeCloseTo(-0.5, 4);
  });

  it('adds both clips together and re-levels the join', async () => {
    const merged = await mergeVoiceSamples([clip(0.2), clip(0.4)]);
    expect(merged.seconds).toBeCloseTo(1, 2);
    expect(merged.note).toContain('2 recordings');

    const joined = await wavSamples(merged.wav);
    expect(joined.length).toBe(22_050);
    let peak = 0;
    for (const value of joined) peak = Math.max(peak, Math.abs(value));
    expect(peak).toBeCloseTo(0.84, 2);
    // Both halves are present, so each keeps its own level relationship.
    expect(Math.abs(joined[0])).toBeLessThan(Math.abs(joined[joined.length - 1]));
  });

  it('leaves a single recording untouched', async () => {
    const only = clip(0.3);
    expect(await mergeVoiceSamples([only])).toBe(only);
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
