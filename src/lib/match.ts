/**
 * Match a metadata-only track (e.g. imported from Spotify) to a playable
 * independent upload. Deliberately conservative: a match must share both the
 * title words and the artist, so we never play a different song than the one
 * the user asked for.
 */

const STOP = new Set([
  'the', 'a', 'an', 'and', 'of', 'feat', 'ft', 'featuring', 'with', 'remaster',
  'remastered', 'version', 'edit', 'radio', 'mix', 'original', 'official',
]);

export function normalize(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(value: string): string[] {
  return normalize(value)
    .split(' ')
    .filter((t) => t.length > 1 && !STOP.has(t));
}

export interface MatchCandidate {
  title: string;
  artist: string;
}

export interface MatchInput {
  title: string;
  artist: string;
}

function coverage(want: string[], have: Set<string>): number {
  if (want.length === 0) return 0;
  let hits = 0;
  for (const token of want) if (have.has(token)) hits += 1;
  return hits / want.length;
}

/** Returns 0..1. Zero means "not the same recording". */
export function matchScore(input: MatchInput, candidate: MatchCandidate): number {
  const wantTitle = tokens(input.title);
  const wantArtist = tokens(input.artist.split(',')[0] ?? '');
  if (wantTitle.length === 0) return 0;

  const candTitle = new Set(tokens(candidate.title));
  const candArtist = new Set(tokens(candidate.artist));
  const combined = new Set([...candTitle, ...candArtist]);

  const titleScore = coverage(wantTitle, combined);
  const artistScore = coverage(wantArtist, combined);

  // Require a genuine artist signal and a strong title signal.
  if (wantArtist.length > 0 && artistScore < 0.5) return 0;
  if (titleScore < 0.7) return 0;

  return Number((titleScore * 0.65 + artistScore * 0.35).toFixed(3));
}

export function bestMatch<T extends MatchCandidate>(
  input: MatchInput,
  candidates: readonly T[],
  minScore = 0.76,
): { candidate: T; score: number } | null {
  let best: { candidate: T; score: number } | null = null;
  for (const candidate of candidates) {
    const score = matchScore(input, candidate);
    if (score >= minScore && (!best || score > best.score)) best = { candidate, score };
  }
  return best;
}
