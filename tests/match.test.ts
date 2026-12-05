import { describe, expect, it } from 'vitest';
import { bestMatch, matchScore, tokens } from '../src/lib/match';

describe('matchScore', () => {
  it('accepts the exact same recording', () => {
    const score = matchScore(
      { title: 'Softcore', artist: 'The Neighbourhood' },
      { title: 'Softcore', artist: 'The Neighbourhood' },
    );
    expect(score).toBeGreaterThan(0.9);
  });

  it('accepts an independent cover that credits the artist', () => {
    const score = matchScore(
      { title: 'Softcore', artist: 'The Neighbourhood' },
      { title: 'The Neighbourhood - Softcore (bootleg)', artist: 'Conductor Henry' },
    );
    expect(score).toBeGreaterThanOrEqual(0.76);
  });

  it('rejects a title match by a different artist', () => {
    expect(
      matchScore({ title: 'Brazil', artist: 'Declan McKenna' }, { title: 'Brazil', artist: 'A Different Band' }),
    ).toBe(0);
  });

  it('rejects a different song by the same artist', () => {
    expect(
      matchScore({ title: 'Brazil', artist: 'Declan McKenna' }, { title: 'Sunrise', artist: 'Declan McKenna' }),
    ).toBe(0);
  });

  it('ignores punctuation, accents and stopwords when comparing', () => {
    expect(tokens('Beyoncé — Halo (Remastered)')).toEqual(['beyonce', 'halo']);
  });
});

describe('bestMatch', () => {
  const candidates = [
    { title: 'Freaks', artist: 'Surf Curse' },
    { title: 'Freaks (live)', artist: 'A Tribute Band' },
    { title: 'Undressed', artist: 'sombr' },
  ];

  it('returns the best candidate above the threshold', () => {
    const result = bestMatch({ title: 'Freaks', artist: 'Surf Curse' }, candidates);
    expect(result?.candidate.artist).toBe('Surf Curse');
    expect(result?.score).toBeGreaterThan(0.9);
  });

  it('returns null when nothing is good enough', () => {
    expect(bestMatch({ title: 'Taste', artist: 'Sabrina Carpenter' }, candidates)).toBeNull();
  });

  it('respects a custom minimum score', () => {
    expect(bestMatch({ title: 'Freaks', artist: 'Surf Curse' }, candidates, 0.99)?.candidate.artist).toBeDefined();
  });
});
