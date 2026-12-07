import type { ProviderEntry, MusicProvider, ProviderReport, ProviderStatus } from './types';
import { mergeAll } from '../rank';
import type { Track } from '../../types';
import * as audius from '../audius';
import * as deezer from '../deezer';
import * as archive from './archive';
import * as wikimedia from './wikimedia';
import * as jamendo from './jamendo';
import * as youtube from '../youtube';
import * as ytmusic from './ytmusic';
import * as audiometa from './audiometa';

/**
 * The provider registry.
 *
 * Every playable source behind one small contract: `status()` says whether it
 * can be used right now, `search()` returns normalised tracks with an explicit
 * `streamKind`. Adding a source is one object in this file, not a change to the
 * search page, the player or the store.
 *
 * The directory also records the sources that were investigated but cannot run
 * in a static browser app, with the exact reason. A provider is never listed as
 * full-length until it has actually been played or probed.
 */

const BUDGET_MS = 11_000;

export const PROVIDERS: MusicProvider[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    homepage: 'https://www.youtube.com/music',
    docsUrl: 'https://developers.google.com/youtube/v3',
    catalogue: 'Official uploads of mainstream releases plus every public playlist (provider estimate)',
    access: 'YouTube Data API v3 with a key in VITE_YOUTUBE_API_KEY. A search costs 100 of the 10,000 free units a day; a playlist page costs 1.',
    playback: 'Full songs in YouTube’s official embedded player — the rights holder’s own upload, never an extracted stream.',
    cost: 'Free. The player may show ads, and those pay the rights holders.',
    licence: 'YouTube and rights-holder terms; playback only through the official player',
    fullLength: 'provider-player',
    integrated: true,
    status: () => (youtube.youtubeEnabled() ? 'live' : 'needs-key'),
    summary: 'Official videos and audio uploads, plus whole public playlists, played by YouTube itself.',
    notes: [
      'Searches are cached for ten minutes and budgeted, because the API charges 100 units a search.',
      'A whole playlist is imported page by page, so a 500-song playlist arrives complete.',
      'Anniefy never downloads, extracts or re-hosts the audio: the official player serves it.',
      'Titles are read as “Artist - Song”, so an upload from a lyrics channel still credits the artist.',
    ],
    search: async (query, options = {}) => ({
      tracks: await youtube.searchTracks(query, options.limit ?? 20, options.signal),
      total: null,
    }),
  },
  {
    id: 'ytmusic',
    name: 'YouTube Music',
    homepage: 'https://music.youtube.com',
    docsUrl: null,
    catalogue: 'YouTube’s whole catalogue as the Music app ranks it — the largest set of official uploads available without a licence',
    access: 'No key, no quota, no account. api/ytmusic.ts asks the same search endpoint the YouTube Music web app uses.',
    playback: 'Full songs in YouTube’s official embedded player — the rights holder’s own upload, never an extracted stream.',
    cost: 'Free. The player may show ads, and those pay the rights holders.',
    licence: 'YouTube and rights-holder terms; playback only through the official player',
    fullLength: 'provider-player',
    integrated: true,
    status: () => ytmusic.ytmusicStatus(),
    summary: 'The Music app’s ranking of the whole YouTube catalogue: mainstream songs, no key and no quota.',
    notes: [
      'It is the search behind the YouTube Music web app, not a published API, so it needs the function in api/ytmusic.ts and can change without notice. The Data API source stays as the supported fallback.',
      'No key and no per-search quota, so searching costs nothing against YouTube’s 10,000-unit daily allowance.',
      'Metadata only: a result is a video id, served by YouTube’s official player. Anniefy never asks for or extracts audio.',
      'On a static host there is no function, so the source reports “needs a server proxy” instead of failing every search.',
    ],
    search: async (query, options = {}) => ({
      tracks: await ytmusic.search(query, options.limit ?? 20, options.signal),
      total: null,
    }),
  },
  {
    id: 'audius',
    name: 'Audius',
    homepage: 'https://audius.co',
    docsUrl: 'https://docs.audius.org',
    catalogue: 'Millions of artist uploads (provider estimate)',
    access: 'No key. Public API at api.audius.co, CORS enabled.',
    playback: 'Full-length direct stream with byte-range seeking.',
    cost: 'Free. Artists keep their rights.',
    licence: 'Each artist’s own upload terms',
    fullLength: 'verified',
    integrated: true,
    status: () => 'live',
    summary: 'Independent artists, uploaded directly to the open Audius network.',
    notes: [
      'The homepage feed, artist pages and genre rooms come from this API.',
      'Requests carry app_name=Anniefy and are cached for five minutes.',
    ],
    search: async (query, options = {}) => ({
      tracks: await audius.searchTracks(query, options.limit ?? 30),
      total: null,
    }),
  },
  {
    id: 'archive',
    name: 'Internet Archive',
    homepage: 'https://archive.org/details/audio',
    docsUrl: 'https://archive.org/developers',
    catalogue: '77,000+ netlabel items; Live Music Archive and 78rpm collections on top',
    access: 'No key. advancedsearch.php + metadata API, CORS enabled.',
    playback: 'Full-length MP3/OGG with byte ranges — verified 5 Dec 2026.',
    cost: 'Free. Non-profit library.',
    licence: 'Per item: Creative Commons, public domain or artist-permitted',
    fullLength: 'verified',
    integrated: true,
    status: () => 'live',
    summary: 'Netlabel releases, live concert recordings and public-domain 78s.',
    notes: [
      'Audio streams from archive.org; Anniefy never copies or rehosts it.',
      'Restricted lending-library items are excluded from results.',
      'Only netlabels, audio_music, etree, opensource_audio and 78rpm are searched.',
    ],
    search: async (query, options = {}) => archive.search(query, options),
  },
  {
    id: 'commons',
    name: 'Wikimedia Commons',
    homepage: 'https://commons.wikimedia.org/wiki/Category:Audio_files',
    docsUrl: 'https://commons.wikimedia.org/w/api.php',
    catalogue: '100M+ free media files; music, spoken word and historic recordings among them (provider estimate)',
    access: 'No key. MediaWiki API with origin=*, CORS enabled.',
    playback: 'Full-length OGG/MP3/Opus/WAV with byte ranges — verified 5 Dec 2026.',
    cost: 'Free. Run by the Wikimedia Foundation.',
    licence: 'Per file: CC BY, CC BY-SA, CC0 or public domain',
    fullLength: 'verified',
    integrated: true,
    status: () => 'live',
    summary: 'Public-domain and CC-licensed audio from the library behind Wikipedia.',
    notes: [
      'Historic 78s, jazz, classical and independent recordings sit alongside spoken-word files.',
      'MIDI and containers a browser cannot play are filtered out.',
      'Duration comes from the file itself, so nothing is guessed.',
    ],
    search: async (query, options = {}) => wikimedia.search(query, options),
  },
  {
    id: 'jamendo',
    name: 'Jamendo',
    homepage: 'https://www.jamendo.com',
    docsUrl: 'https://developer.jamendo.com/v3.0',
    catalogue: '600,000+ tracks (provider estimate)',
    access: 'Keyless through the Openverse audio index; Jamendo’s own API needs a client_id.',
    playback: 'Full-length MP3 from Jamendo storage — verified 5 Dec 2026.',
    cost: 'Free catalogue; commercial use of the API needs a Jamendo agreement.',
    licence: 'Creative Commons, per track (attribution required)',
    fullLength: 'verified',
    integrated: true,
    status: () => 'live',
    summary: 'Creative Commons music from independent artists and labels.',
    notes: [
      'Jamendo’s API sends no CORS header and has no JSONP, so search goes through Openverse.',
      'Openverse’s anonymous quota is small and can answer 401; Jamendo then rests for 15 minutes instead of retrying on every keystroke.',
      'Freesound previews are filtered out: a preview is never shown as a full song.',
      'Attribution text from Openverse is stored on every track.',
    ],
    search: async (query, options = {}) => jamendo.search(query, options),
  },
  {
    id: 'deezer',
    name: 'Deezer',
    homepage: 'https://www.deezer.com',
    docsUrl: 'https://developers.deezer.com/api',
    catalogue: '120M+ tracks (provider estimate)',
    access: 'No key. Public search API via JSONP.',
    playback: 'Deezer’s widget plays 30 seconds to signed-out visitors and the whole song once signed in; the API exposes no third-party stream.',
    cost: 'Free search. Playback is Deezer’s own service.',
    licence: 'Deezer catalogue licences',
    fullLength: 'provider-player',
    integrated: true,
    status: () => 'live',
    summary: 'Major-label and mainstream releases, played by Deezer itself.',
    notes: [
      'Anniefy holds no licence for this audio, so it never touches the file.',
      'Pressing play first looks for the same recording as a full independent upload, so many releases play in full here.',
      'When none exists, the result is a hand-off to Deezer’s player, clearly labelled.',
    ],
    search: async (query, options = {}) => ({
      tracks: await deezer.searchTracks(query, options.limit ?? 40),
      total: null,
    }),
  },
  {
    id: 'audiometa',
    name: 'Audiometa',
    homepage: 'https://audiometa.io',
    docsUrl: 'https://api.audiometa.io/v1/docs',
    catalogue: '9.6M+ tracks, 850k artists, 1.1M albums (provider figure)',
    access: 'Free API key. Anniefy calls it through its own function, so AUDIOMETA_API_KEY stays on the server.',
    playback: 'No audio of its own. A result plays when a full open upload of the same recording exists — otherwise it is listed with nothing to play.',
    cost: 'Free. It is still seeding its catalogue, so small independent artists can be missing.',
    licence: 'Aggregated public metadata; audio rights stay with each platform',
    fullLength: 'provider-player',
    integrated: true,
    status: () => audiometa.audiometaStatus(),
    summary: 'BPM, key, ISRC, play counts and cross-platform metadata for million of tracks, played by the platform that owns them.',
    notes: [
      'It is a metadata catalogue: it never streams audio, so a result plays when a full open upload of the same recording exists — otherwise it is listed with nothing to play.',
      'Each search is cached for five minutes, and the top results are read in full once so every row has artwork and a platform link.',
      'The key has no VITE_ prefix — it is read by api/audiometa.ts, never bundled into the app.',
      'Needs a server: on GitHub Pages there is no function, so the source reports itself unavailable rather than failing every search.',
    ],
    search: async (query, options = {}) => ({
      tracks: await audiometa.search(query, options.limit ?? 12),
      total: null,
    }),
  },
];

/**
 * Investigated, and kept visible so nobody assumes the catalogue is bigger
 * than it is. None of these can stream inside a static browser app today.
 */
export const RESEARCHED: ProviderEntry[] = [
  {
    id: 'ccmixter',
    name: 'ccMixter',
    homepage: 'https://ccmixter.org',
    docsUrl: 'https://ccmixter.org/api',
    catalogue: 'Tens of thousands of CC-licensed remixes and samples',
    access: 'Public query API, but responses are text/plain with no CORS header and no JSONP (tested 5 Dec 2026).',
    playback: 'Full MP3s are CC-licensed; a server proxy is required to reach them from a browser.',
    cost: 'Free.',
    licence: 'Creative Commons, often non-commercial',
    fullLength: 'unverified',
    integrated: false,
    status: () => 'needs-backend',
    summary: 'A remix community with generous licences and no browser-reachable API.',
    notes: [
      'Adding it needs a small backend proxy; a static build cannot bypass the missing CORS header.',
      'Searching it from the client would fail silently, so it is not queried.',
    ],
  },
  {
    id: 'musicbrainz',
    name: 'MusicBrainz',
    homepage: 'https://musicbrainz.org',
    docsUrl: 'https://musicbrainz.org/doc/MusicBrainz_API',
    catalogue: '30M+ recordings (provider estimate)',
    access: 'No key. CORS enabled; a descriptive User-Agent and ~1 request/second are required.',
    playback: 'None. Metadata and identifiers only.',
    cost: 'Free, non-profit.',
    licence: 'CC0 metadata',
    fullLength: 'metadata-only',
    integrated: false,
    status: () => 'metadata-only',
    summary: 'The open music encyclopaedia: release dates, credits and identifiers.',
    notes: [
      'Useful for enriching artwork and release data, but it has no audio.',
      'Not wired yet because per-track lookups would add seconds to every search.',
    ],
  },
  {
    id: 'cover-art-archive',
    name: 'Cover Art Archive',
    homepage: 'https://coverartarchive.org',
    docsUrl: 'https://musicbrainz.org/doc/Cover_Art_Archive/API',
    catalogue: 'Artwork for MusicBrainz releases',
    access: 'No key. Images load directly; needs a MusicBrainz release id.',
    playback: 'None. Artwork only.',
    cost: 'Free.',
    licence: 'Artwork rights stay with the uploaders',
    fullLength: 'metadata-only',
    integrated: false,
    status: () => 'metadata-only',
    summary: 'Front covers keyed to MusicBrainz releases.',
    notes: ['Would pair with a MusicBrainz lookup once enrichment is added.'],
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    homepage: 'https://soundcloud.com',
    docsUrl: 'https://developers.soundcloud.com',
    catalogue: '400M+ tracks (provider estimate)',
    access: 'New API app registration has been closed since 2019; only approved partners get API access.',
    playback: 'Full playback is not licensed to third-party apps; the official widget is the only route.',
    cost: 'API access by partner agreement.',
    licence: 'SoundCloud and rights-holder terms',
    fullLength: 'unverified',
    integrated: false,
    status: () => 'licence-required',
    summary: 'Huge catalogue, but no API or streaming rights for a new independent app.',
    notes: [
      'An iframe widget could play individual public tracks, but search needs API access Anniefy does not have.',
      'No audio is scraped or extracted.',
    ],
  },
  {
    id: 'apple-music',
    name: 'Apple Music',
    homepage: 'https://www.apple.com/apple-music',
    docsUrl: 'https://developer.apple.com/documentation/musickitjs',
    catalogue: '100M+ songs (provider estimate)',
    access: 'MusicKit JS plus a developer token signed with an Apple private key, which requires a backend and the Apple Developer Program.',
    playback: 'Requires the listener’s Apple Music subscription; non-subscribers get short previews that must be labelled as such.',
    cost: 'Apple Developer Program membership (paid) plus a MusicKit agreement.',
    licence: 'Apple Media Services terms',
    fullLength: 'unverified',
    integrated: false,
    status: () => 'licence-required',
    summary: 'Full-length playback only for paying subscribers, behind a signed developer token.',
    notes: [
      'A frontend-only app cannot hold the signing key, and the user asked for no secrets in frontend code.',
      'Not integrated because it cannot be tested without a paid Apple developer account.',
    ],
  },
  {
    id: 'dogmazic',
    name: 'Dogmazic',
    homepage: 'https://www.dogmazic.net',
    docsUrl: null,
    catalogue: 'Historically ~30,000 libre-music tracks',
    access: 'No documented public API; the site has been intermittently offline for years.',
    playback: 'Full downloads were offered under libre licences; availability is not reliable.',
    cost: 'Free.',
    licence: 'Libre / Creative Commons',
    fullLength: 'unverified',
    integrated: false,
    status: () => 'unavailable',
    summary: 'An early libre-music catalogue with no dependable API or uptime.',
    notes: ['Revisit if the project publishes a stable API.'],
  },
];

export const DIRECTORY: ProviderEntry[] = [...PROVIDERS, ...RESEARCHED];

export const STATUS_LABEL: Record<ProviderStatus, string> = {
  live: 'Streaming now',
  'needs-key': 'Needs an API key',
  'needs-backend': 'Needs a server proxy',
  'licence-required': 'Licence required',
  'metadata-only': 'Metadata only',
  unavailable: 'Unavailable',
};

export const FULL_LENGTH_LABEL: Record<ProviderEntry['fullLength'], string> = {
  verified: 'Full length verified',
  'provider-player': 'Full song in provider’s player',
  'metadata-only': 'Metadata only',
  unverified: 'Not verified',
};

export interface ProviderCard extends ProviderEntry {
  current: ProviderStatus;
}

/**
 * A quota or auth failure will not fix itself on the next keystroke, so the
 * source rests for a while instead of being hammered by every search.
 */
const DOWN_MS = 15 * 60_000;
const downUntil = new Map<string, number>();

function noteFailure(id: string, message: string): void {
  if (/\b(401|403|429)\b/.test(message)) downUntil.set(id, Date.now() + DOWN_MS);
}

/** The provider's own status, overridden while it is resting after a failure. */
export function statusOf(entry: ProviderEntry): ProviderStatus {
  if ((downUntil.get(entry.id) ?? 0) > Date.now()) return 'unavailable';
  return entry.status();
}

/** Everything the sources page renders, with status resolved. */
export function providerCards(): ProviderCard[] {
  return DIRECTORY.map((entry) => ({ ...entry, current: statusOf(entry) }));
}

/** Providers that can actually answer a search right now. */
export function liveProviders(): MusicProvider[] {
  return PROVIDERS.filter((provider) => statusOf(provider) === 'live');
}

function failureMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError') return 'Timed out';
    return error.message;
  }
  return 'Unavailable';
}

async function run(
  provider: MusicProvider,
  query: string,
  limit: number,
  outer?: AbortSignal,
): Promise<{ provider: MusicProvider; tracks: Track[]; total: number | null; ms: number; error: string | null }> {
  const started = Date.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  outer?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(), BUDGET_MS);
  try {
    const result = await provider.search(query, { limit, signal: controller.signal });
    return { provider, tracks: result.tracks, total: result.total, ms: Date.now() - started, error: null };
  } catch (error) {
    const message = failureMessage(error);
    noteFailure(provider.id, message);
    return { provider, tracks: [], total: null, ms: Date.now() - started, error: message };
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}

/**
 * One query, every live provider, one merged list.
 *
 * Each source gets its own budget, so a slow catalogue cannot hold the results
 * hostage. Failures are reported per provider instead of hiding the sources
 * that did answer.
 */
export async function searchEverywhere(
  query: string,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<{ tracks: Track[]; reports: ProviderReport[] }> {
  const term = query.trim();
  if (!term) return { tracks: [], reports: [] };

  const limit = Math.min(40, Math.max(8, options.limit ?? 24));
  const outcomes = await Promise.all(liveProviders().map((provider) => run(provider, term, limit, options.signal)));

  const reports: ProviderReport[] = outcomes.map((outcome) => ({
    id: outcome.provider.id,
    name: outcome.provider.name,
    status: statusOf(outcome.provider),
    tracks: outcome.tracks.length,
    total: outcome.total,
    ms: outcome.ms,
    error: outcome.error,
  }));

  // Full-stream providers first, so a duplicate keeps the copy Anniefy plays.
  const groups = outcomes.map((outcome) => outcome.tracks);
  return { tracks: mergeAll(groups, term).slice(0, 120), reports };
}

/**
 * Fills the provider caches while the app is idle, so the first search and the
 * first homepage shelf do not pay the network cost. Once per browser session.
 */
export function warmProviders(): void {
  if (typeof window === 'undefined') return;
  const marker = 'anniefy.providers.warmed.v1';
  try {
    if (sessionStorage.getItem(marker)) return;
    sessionStorage.setItem(marker, '1');
  } catch {
    // Private mode: warming is optional.
  }

  const work = async () => {
    for (const query of ['lo-fi', 'jazz', 'piano']) {
      try {
        await archive.search(query, { limit: 6 });
      } catch {
        // A warm-up failure is not a user-visible error.
      }
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => void work(), { timeout: 5000 });
  } else {
    window.setTimeout(() => void work(), 1800);
  }
}
