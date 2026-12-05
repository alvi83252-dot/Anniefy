import { describe, expect, it } from 'vitest';
import {
  archiveQuery,
  archiveTracks,
  licenceLabel,
  parseLength,
  pickAudioFiles,
  type ArchiveDoc,
  type ArchiveItem,
} from '../src/lib/providers/archive';
import { toTrack as jamendoTrack } from '../src/lib/providers/jamendo';
import { commonsGenre, plainText, toTrack as commonsTrack } from '../src/lib/providers/wikimedia';
import { PROVIDERS, providerCards } from '../src/lib/providers/registry';
import { mergeAll } from '../src/lib/rank';
import type { Track } from '../src/types';

const doc: ArchiveDoc = {
  identifier: 'hw016',
  title: 'Clot EP',
  creator: 'giddines scraps',
  downloads: 5000,
  licenseurl: 'https://creativecommons.org/licenses/by-nd/4.0/',
};

const item: ArchiveItem = {
  metadata: {
    identifier: 'hw016',
    title: 'Clot EP',
    creator: 'giddines scraps',
    date: '2006-12-24',
    licenseurl: 'https://creativecommons.org/licenses/by-nd/4.0/',
    subject: ['hip hop'],
  },
  files: [
    { name: 'hw016_01_death.flac', format: '24bit Flac', track: '1' },
    { name: 'hw016_01_death.mp3', format: 'VBR MP3', track: '1', title: 'Death Alchimik', length: '514.32' },
    { name: 'hw016_02_iron.mp3', format: 'VBR MP3', track: '2', title: 'Iron Dust', length: '500.04' },
    { name: 'hw016_03_ident.mp3', format: 'VBR MP3', track: '3', title: 'Ident', length: '8.5' },
  ],
};

function fixture(id: string, overrides: Partial<Track> = {}): Track {
  return {
    id,
    source: 'deezer',
    sourceId: id,
    title: 'Blinding Lights',
    artist: 'The Weeknd',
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
    audioUrl: null,
    playable: false,
    streamKind: 'external',
    ...overrides,
  };
}

describe('Internet Archive queries', () => {
  it('keeps search words but strips Lucene control characters', () => {
    const query = archiveQuery('AC/DC: "Live" (1979)');
    expect(query).toContain('mediatype:(audio)');
    expect(query).toContain('netlabels');
    expect(query).not.toContain('"');
    expect(query).not.toMatch(/\(1979\)/);
  });

  it('returns nothing for an empty query', () => {
    expect(archiveQuery('   ')).toBe('');
  });
});

describe('Internet Archive lengths', () => {
  it('reads the archive’s fractional seconds', () => {
    expect(parseLength('514.32')).toBe(514_320);
    expect(parseLength('500.04')).toBe(500_040);
  });

  it('reads clock notation', () => {
    expect(parseLength('3:24')).toBe(204_000);
    expect(parseLength('1:02:03')).toBe(3_723_000);
  });

  it('treats missing or nonsense values as unknown', () => {
    expect(parseLength(undefined)).toBe(0);
    expect(parseLength('')).toBe(0);
    expect(parseLength('n/a')).toBe(0);
  });
});

describe('Internet Archive file selection', () => {
  it('drops FLAC originals, prefers MP3 derivatives and keeps release order', () => {
    const files = pickAudioFiles(item.files ?? []);
    expect(files.map((file) => file.name)).toEqual([
      'hw016_01_death.mp3',
      'hw016_02_iron.mp3',
      'hw016_03_ident.mp3',
    ]);
  });

  it('keeps one copy of a song when several formats exist', () => {
    const files = pickAudioFiles([
      { name: 'song.ogg', format: 'Ogg Vorbis', track: '1' },
      { name: 'song.mp3', format: 'VBR MP3', track: '1' },
    ]);
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('song.mp3');
  });
});

describe('Creative Commons labels', () => {
  it('names common licences in words', () => {
    expect(licenceLabel('https://creativecommons.org/licenses/by-nc-sa/4.0/')).toBe('CC BY-NC-SA 4.0');
    expect(licenceLabel('https://creativecommons.org/publicdomain/zero/1.0/')).toBe('CC0 public domain');
    expect(licenceLabel('https://creativecommons.org/publicdomain/mark/1.0/')).toBe('Public domain');
    expect(licenceLabel(null)).toContain('Open licence');
  });
});

describe('Internet Archive mapping', () => {
  it('maps an item into full-length, seekable tracks', () => {
    const tracks = archiveTracks(doc, item);
    expect(tracks).toHaveLength(2);

    const [first] = tracks;
    expect(first.id).toBe('archive:hw016:hw016_01_death.mp3');
    expect(first.source).toBe('archive');
    expect(first.title).toBe('Death Alchimik');
    expect(first.artist).toBe('giddines scraps');
    expect(first.albumId).toBe('archive:hw016');
    expect(first.durationMs).toBe(514_320);
    expect(first.playable).toBe(true);
    expect(first.streamKind).toBe('full');
    expect(first.audioUrl).toBe('https://archive.org/download/hw016/hw016_01_death.mp3');
    expect(first.art).toBe('https://archive.org/services/img/hw016');
    expect(first.license).toContain('CC BY-ND 4.0');
    expect(first.year).toBe('2006');
  });

  it('skips idents and samples that are not songs', () => {
    expect(archiveTracks(doc, item).some((track) => track.title === 'Ident')).toBe(false);
  });

  it('skips restricted lending-library items', () => {
    const restricted: ArchiveItem = {
      ...item,
      metadata: { ...item.metadata, 'access-restricted-item': 'true' },
    };
    expect(archiveTracks(doc, restricted)).toEqual([]);
  });

  it('returns nothing when the item metadata could not be read', () => {
    expect(archiveTracks(doc, null)).toEqual([]);
  });
});

describe('Jamendo via Openverse', () => {
  const base = {
    id: '5d08a8ad-73b2-45e8-a26d-e1363add3c85',
    title: 'Old Movie Ragtime Piano',
    creator: 'Akashic Records',
    duration: 72_000,
    url: 'https://prod-1.storage.jamendo.com/?trackid=923463&format=mp32',
    thumbnail: 'https://api.openverse.org/v1/audio/5d08a8ad/thumb/',
    license_url: 'https://creativecommons.org/licenses/by-nc-nd/3.0/',
    provider: 'jamendo',
    filetype: 'mp32',
    category: 'music',
  };

  it('maps a full Jamendo track with its licence and attribution', () => {
    const track = jamendoTrack(base);
    expect(track?.source).toBe('jamendo');
    expect(track?.playable).toBe(true);
    expect(track?.streamKind).toBe('full');
    expect(track?.durationMs).toBe(72_000);
    expect(track?.audioUrl).toContain('jamendo.com');
    expect(track?.license).toContain('CC BY-NC-ND 3.0');
  });

  it('never offers a Freesound preview as a full song', () => {
    expect(jamendoTrack({ ...base, provider: 'freesound' })).toBeNull();
    expect(
      jamendoTrack({ ...base, url: 'https://cdn.freesound.org/previews/186/186942_1-hq.mp3' }),
    ).toBeNull();
  });

  it('labels a result without a known length as a preview', () => {
    expect(jamendoTrack({ ...base, duration: 0 })?.streamKind).toBe('preview');
  });

  it('rejects speech and unplayable formats', () => {
    expect(jamendoTrack({ ...base, category: 'spoken' })).toBeNull();
    expect(jamendoTrack({ ...base, filetype: 'flac' })).toBeNull();
  });
});

describe('Wikimedia Commons', () => {
  const page = {
    title: 'File:Jazz at the park.ogg',
    videoinfo: [
      {
        url: 'https://upload.wikimedia.org/wikipedia/commons/1/1a/Jazz_at_the_park.ogg',
        mime: 'application/ogg',
        duration: 205.72,
        descriptionurl: 'https://commons.wikimedia.org/wiki/File:Jazz_at_the_park.ogg',
        extmetadata: {
          LicenseShortName: { value: 'CC0' },
          Artist: { value: '<a href="#">Manwithmetalpig</a>' },
          DateTimeOriginal: { value: '2025-08-12' },
          Categories: { value: 'CC-Zero|Audio files of jazz music' },
        },
      },
    ],
  };

  it('maps a full track with duration, licence and a plain-text artist', () => {
    const track = commonsTrack(page);
    expect(track?.source).toBe('commons');
    expect(track?.playable).toBe(true);
    expect(track?.streamKind).toBe('full');
    expect(track?.title).toBe('Jazz at the park');
    expect(track?.artist).toBe('Manwithmetalpig');
    expect(track?.durationMs).toBe(205_720);
    expect(track?.license).toBe('Wikimedia Commons · CC0');
    expect(track?.genre).toBe('Jazz');
    expect(track?.year).toBe('2025');
  });

  it('rejects MIDI, which a browser cannot play', () => {
    const midi = { ...page, videoinfo: [{ ...page.videoinfo[0], mime: 'audio/midi' }] };
    expect(commonsTrack(midi)).toBeNull();
  });

  it('accepts the application/ogg form Commons actually returns', () => {
    expect(commonsTrack(page)?.playable).toBe(true);
  });

  it('strips HTML from credit fields', () => {
    expect(plainText('<span class="x">A &amp; B</span>')).toBe('A & B');
  });

  it('reads a genre from Commons categories', () => {
    expect(commonsGenre('Audio files of blues music')).toBe('Blues');
    expect(commonsGenre('Self-published work')).toBeNull();
  });
});

describe('cross-provider merging', () => {
  it('keeps the full stream when another provider also has the song', () => {
    const external = fixture('deezer:1', { popularity: 1 });
    const full = fixture('archive:1', {
      source: 'archive',
      sourceId: 'hw016/song.mp3',
      playable: true,
      audioUrl: 'https://archive.org/download/hw016/song.mp3',
      streamKind: 'full',
      popularity: 0,
    });
    expect(mergeAll([[external], [full]], 'blinding lights').map((track) => track.id)).toEqual([
      'archive:1',
    ]);
  });

  it('keeps a preview instead of an external entry for the same recording', () => {
    const full = fixture('archive:1', {
      source: 'archive',
      playable: true,
      audioUrl: 'https://example.com/a.mp3',
      streamKind: 'full',
    });
    const preview = fixture('jamendo:1', {
      source: 'jamendo',
      playable: true,
      audioUrl: 'https://example.com/p.mp3',
      streamKind: 'preview',
    });
    expect(mergeAll([[preview], [full]]).map((track) => track.id)).toEqual(['archive:1']);
  });
});

describe('provider registry', () => {
  it('lists every integrated provider with a search function', () => {
    expect(PROVIDERS.length).toBeGreaterThanOrEqual(4);
    for (const provider of PROVIDERS) {
      expect(provider.search).toBeTypeOf('function');
      // YouTube declares 'needs-key' until VITE_YOUTUBE_API_KEY is present.
      expect(['live', 'needs-key']).toContain(provider.status());
      expect(provider.catalogue.length).toBeGreaterThan(10);
    }
  });

  it('is honest about sources that cannot stream in a browser', () => {
    const cards = providerCards();
    const byId = new Map(cards.map((card) => [card.id, card]));
    expect(byId.get('ccmixter')?.current).toBe('needs-backend');
    expect(byId.get('musicbrainz')?.current).toBe('metadata-only');
    expect(byId.get('apple-music')?.current).toBe('licence-required');
    expect(byId.get('dogmazic')?.current).toBe('unavailable');
  });

  it('only claims verified full length for tested sources', () => {
    const verified = providerCards()
      .filter((card) => card.fullLength === 'verified')
      .map((card) => card.id);
    expect(verified).toEqual(['audius', 'archive', 'commons', 'jamendo']);
  });
});
