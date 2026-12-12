import { describe, expect, it } from 'vitest';
import { playlistView, readNextData } from '../api/spotify';

/** One row as Spotify's public embed page writes it. */
function row(index: number, overrides: Record<string, unknown> = {}) {
  return {
    uri: `spotify:track:${String(index).padStart(22, '0')}`,
    title: `Song ${index}`,
    subtitle: 'The Weeknd',
    duration: 201_000,
    isPlayable: true,
    entityType: 'track',
    ...overrides,
  };
}

function entity(tracks: unknown[]) {
  return {
    name: 'Cafe',
    subtitle: 'Annemari.06',
    coverArt: { sources: [{ url: 'https://i.scdn.co/image/cover.jpg' }] },
    trackList: tracks,
  };
}

describe('reading a playlist from its public view', () => {
  it('keeps every real song and their order', () => {
    const view = playlistView(entity([row(1), row(2), row(3)]), 'pl');
    expect(view?.name).toBe('Cafe');
    expect(view?.owner).toBe('Annemari.06');
    expect(view?.cover).toBe('https://i.scdn.co/image/cover.jpg');
    expect(view?.tracks.map((track) => track.title)).toEqual(['Song 1', 'Song 2', 'Song 3']);
    expect(view?.tracks[0].artist).toBe('The Weeknd');
    expect(view?.tracks[0].durationMs).toBe(201_000);
    expect(view?.truncated).toBe(false);
  });

  it('skips rows that are not Spotify tracks', () => {
    const view = playlistView(
      entity([
        row(1),
        { uri: 'spotify:episode:abcdefghijklmnopqrstuv', title: 'An episode', subtitle: 'Someone' },
        { uri: 'spotify:local:a:b:1', title: 'A local file', subtitle: 'Me' },
        { uri: 'spotify:track:short', title: 'Broken id' },
        { uri: 'spotify:track:000000000000000000000009', title: '' },
      ]),
      'pl',
    );
    expect(view?.tracks.map((track) => track.title)).toEqual(['Song 1']);
  });

  it('says when the public view stopped at its 100-song limit', () => {
    const rows = Array.from({ length: 100 }, (_, index) => row(index));
    expect(playlistView(entity(rows), 'pl')?.truncated).toBe(true);
    expect(playlistView(entity(rows.slice(0, 99)), 'pl')?.truncated).toBe(false);
  });

  it('carries a region block through instead of hiding it', () => {
    const view = playlistView(entity([row(1, { isPlayable: false })]), 'pl');
    expect(view?.tracks[0].playable).toBe(false);
  });

  it('returns null for a page with no playlist in it', () => {
    expect(playlistView(null, 'pl')).toBeNull();
  });
});

describe('finding the data in the embed page', () => {
  it('parses the JSON blob', () => {
    const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: { pageProps: { state: { data: { entity: { name: 'X' } } } } },
    })}</script></html>`;
    expect(readNextData(html)?.props?.pageProps?.state?.data?.entity?.name).toBe('X');
  });

  it('returns null when the blob is missing or broken', () => {
    expect(readNextData('<html></html>')).toBeNull();
    expect(
      readNextData('<script id="__NEXT_DATA__" type="application/json">{oops</script>'),
    ).toBeNull();
  });
});
