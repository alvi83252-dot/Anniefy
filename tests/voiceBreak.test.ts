import { describe, expect, it } from 'vitest';
import { voiceBreakMs } from '../src/lib/speech';

describe('the native voice break', () => {
  it('gives even a one-word line enough time to be said', () => {
    expect(voiceBreakMs('Hi')).toBe(5000);
  });

  it('grows with the length of the line', () => {
    const short = voiceBreakMs('That was Nova with Lofi One.');
    const long = voiceBreakMs(
      'That was Nova with Lofi One, and next up is something from the same record, so stay where you are and keep the volume up.',
    );
    expect(long).toBeGreaterThan(short);
  });

  it('never holds the record for more than a minute', () => {
    expect(voiceBreakMs('word '.repeat(400))).toBeLessThanOrEqual(60_000);
  });

  it('treats an empty line as a short break rather than none', () => {
    expect(voiceBreakMs('   ')).toBe(5000);
  });
});
