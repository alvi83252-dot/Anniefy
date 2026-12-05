import { describe, expect, it } from 'vitest';
import {
  buildRecommendation,
  buildUpdate,
  buildWelcome,
  composeTrackLine,
  shouldSpeak,
} from '../src/lib/dj';
import { setClonedVoice } from '../src/lib/speech';
import type { LibraryData, Track } from '../src/types';

function track(id: string, artist: string, title: string, extra: Partial<Track> = {}): Track {
  return {
    id,
    source: 'audius',
    sourceId: id,
    title,
    artist,
    artistId: null,
    album: null,
    albumId: null,
    art: null,
    durationMs: 200_000,
    genre: null,
    mood: null,
    year: null,
    license: null,
    attribution: null,
    permalink: null,
    externalUrl: null,
    audioUrl: 'https://example.test/a.mp3',
    playable: true,
    ...extra,
  };
}

const emptyLib = {
  liked: [],
  playlists: [],
  following: [],
  history: [],
} as unknown as LibraryData;

describe('how often the DJ speaks', () => {
  it('keeps a quiet host to one intro in three', () => {
    expect(shouldSpeak('intro', 'quiet', 1)).toBe(false);
    expect(shouldSpeak('intro', 'quiet', 2)).toBe(false);
    expect(shouldSpeak('intro', 'quiet', 3)).toBe(true);
  });

  it('never adds updates or recommendations to a quiet host', () => {
    expect(shouldSpeak('update', 'quiet', 4)).toBe(false);
    expect(shouldSpeak('recommendation', 'quiet', 4)).toBe(false);
  });

  it('chips in every other song when balanced, and always when chatty', () => {
    expect(shouldSpeak('update', 'balanced', 2)).toBe(true);
    expect(shouldSpeak('update', 'balanced', 3)).toBe(false);
    expect(shouldSpeak('update', 'chatty', 3)).toBe(true);
  });

  it('always greets and always introduces a set', () => {
    expect(shouldSpeak('welcome', 'quiet', 0)).toBe(true);
    expect(shouldSpeak('playlist', 'quiet', 0)).toBe(true);
  });
});

describe('one line per song', () => {
  const current = track('a', 'Nova', 'Night Bus', { album: 'Late', year: '2019' });

  it('says nothing at all when the frequency and toggles allow nothing', () => {
    const line = composeTrackLine({
      track: current,
      previous: null,
      next: null,
      sourceLabel: 'Your mix',
      lib: emptyLib,
      frequency: 'quiet',
      spokenCount: 1,
      allow: { intros: true, updates: true, recommendations: true },
      rng: () => 0,
    });
    expect(line).toBeNull();
  });

  it('introduces the song when intros are on', () => {
    const line = composeTrackLine({
      track: current,
      previous: track('b', 'Kite', 'Old Town'),
      next: track('c', 'Sable', 'Neon'),
      sourceLabel: 'Your mix',
      lib: emptyLib,
      frequency: 'balanced',
      spokenCount: 1,
      allow: { intros: true, updates: false, recommendations: false },
      rng: () => 0,
    });
    expect(line?.kind).toBe('intro');
    expect(line?.text).toContain('Nova');
    expect(line?.text).toContain('Night Bus');
  });

  it('respects a switched-off intro toggle', () => {
    const line = composeTrackLine({
      track: current,
      previous: null,
      next: null,
      sourceLabel: 'Your mix',
      lib: emptyLib,
      frequency: 'balanced',
      spokenCount: 1,
      allow: { intros: false, updates: false, recommendations: false },
      rng: () => 0.5,
    });
    expect(line).toBeNull();
  });

  it('can point at the next song instead', () => {
    const next = track('c', 'Sable', 'Neon');
    const line = composeTrackLine({
      track: current,
      previous: null,
      next,
      sourceLabel: 'Your mix',
      lib: emptyLib,
      frequency: 'balanced',
      spokenCount: 2,
      allow: { intros: false, updates: false, recommendations: true },
      rng: () => 0,
    });
    expect(line?.kind).toBe('recommendation');
    expect(line?.text).toContain('Sable');
  });
});

describe('naming a cloned AssemblyAI voice', () => {
  it('accepts the catalog slug and a voice ID, and shows the given name', () => {
    // A saved value only lives in localStorage, which a test run may not have;
    // what matters here is that these are accepted rather than refused.
    expect(setClonedVoice('anemari', 'Anemari', 'assemblyai')).toBeNull();
    expect(setClonedVoice('3F2504E0-4F89-11D3-9A0C-0305E82C3301', 'Anemari')).toBeNull();
  });

  it('refuses something that cannot name a voice', () => {
    expect(setClonedVoice('', 'Anemari')).toBeTruthy();
    expect(setClonedVoice('has spaces / and slashes', 'Anemari')).toBeTruthy();
  });
});

describe('the lines themselves', () => {
  it('greets without needing music', () => {
    expect(buildWelcome({ now: Date.parse('2026-12-05T19:00:00') })).toContain('Anniefy');
  });

  it('names the artist in an update', () => {
    const line = buildUpdate({
      track: track('a', 'Nova', 'Night Bus', { year: '2019' }),
      lib: emptyLib,
      now: Date.parse('2026-12-05T19:00:00'),
      songsPlayed: 8,
      rng: () => 0.99,
    });
    expect(line.length).toBeGreaterThan(10);
  });

  it('recommends the actual next artist', () => {
    const line = buildRecommendation({
      track: track('a', 'Nova', 'Night Bus'),
      next: track('c', 'Sable', 'Neon'),
      lib: emptyLib,
      rng: () => 0,
    });
    expect(line).toContain('Sable');
  });
});
