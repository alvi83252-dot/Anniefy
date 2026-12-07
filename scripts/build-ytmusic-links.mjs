// Gives every bundled song that Anniefy cannot stream itself a YouTube match,
// so it plays in full in YouTube's official player instead of sitting there
// with nothing to play.
//
//   node scripts/build-ytmusic-links.mjs src/data/tate-mcrae.json src/data/main-mix.json
//
// The catalogue files come from Audiometa, which is metadata only. This pass
// asks YouTube Music for each song and keeps the row that shares its title,
// credits one of its artists and runs within eight seconds of the catalogue's
// length, so a cover, a remix or a live take is never attached to the original.
// When the Music catalogue has no recording for a song (a licensing gap, not a
// name problem), a plain youtube.com search is tried and the same rules apply
// to the video's own title and channel.
//
// A matched track becomes a `ytmusic:` track: the same identity a search result
// has, so the two deduplicate, and playback goes through YouTube's own player.
import fs from 'node:fs';

const MUSIC_SEARCH = 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false';
const WEB_SEARCH = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';
const MUSIC_VERSION = '1.20240701.00.00';
const WEB_VERSION = '2.20240701.00.00';
/** The Music app's "Songs" tab filter, so results are recordings, not videos. */
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA==';
const GAP_MS = 250;
const DURATION_TOLERANCE = 8_000;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let slot = 0;

async function postJson(url, body, headers) {
  const now = Date.now();
  const waitFor = Math.max(0, slot - now);
  slot = Math.max(now, slot) + GAP_MS;
  if (waitFor > 0) await wait(waitFor);

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': USER_AGENT, ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`YouTube answered ${res.status}`);
  return res.json();
}

function collect(node, key, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, key, out);
    return;
  }
  for (const [name, value] of Object.entries(node)) {
    if (name === key && value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(value);
      continue;
    }
    collect(value, key, out);
  }
}

function text(value) {
  if (!value || typeof value !== 'object') return '';
  if (typeof value.simpleText === 'string') return value.simpleText.trim();
  if (!Array.isArray(value.runs)) return '';
  return value.runs.map((run) => (typeof run?.text === 'string' ? run.text : '')).join('').trim();
}

function clock(value) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? '').trim());
  if (!match) return 0;
  const [, a, b, c] = match;
  const seconds = c ? Number(a) * 3_600 + Number(b) * 60 + Number(c) : Number(a) * 60 + Number(b);
  return seconds * 1000;
}

/** Punctuation, accents and casing never decide whether two titles are a song. */
function flat(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** "Artist - Song ft. Someone" → the song, without the credit. */
function songOfTitle(raw) {
  const split = String(raw ?? '').match(/^(.{2,80}?)\s+[-–—]\s+(.+)$/);
  return split ? split[2] : String(raw ?? '');
}

function musicRows(body) {
  const nodes = [];
  collect(body, 'musicResponsiveListItemRenderer', nodes);
  const rows = [];
  for (const node of nodes) {
    const videoId = node?.playlistItemData?.videoId;
    if (typeof videoId !== 'string' || !/^[A-Za-z0-9_-]{6,}$/.test(videoId)) continue;
    const columns = (Array.isArray(node.flexColumns) ? node.flexColumns : []).map((column) =>
      text(column?.musicResponsiveListItemFlexColumnRenderer?.text),
    );
    const title = columns[0] ?? '';
    if (!title) continue;
    const parts = (columns[1] ?? '')
      .split(/\s*[•·]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    let durationMs = 0;
    const meta = [];
    for (const part of parts) {
      const ms = clock(part);
      if (ms > 0 && durationMs === 0) durationMs = ms;
      else if (ms === 0) meta.push(part);
    }
    if (/^(song|video|music video|single|album|ep|playlist)$/i.test(meta[0] ?? '')) meta.shift();
    rows.push({ videoId, title, artist: meta[0] ?? '', album: meta[1] ?? null, durationMs });
  }
  return rows;
}

function webRows(body) {
  const nodes = [];
  collect(body, 'videoRenderer', nodes);
  return nodes
    .filter((node) => typeof node.videoId === 'string' && /^[A-Za-z0-9_-]{6,}$/.test(node.videoId))
    .map((node) => ({
      videoId: node.videoId,
      title: text(node.title),
      artist: text(node.ownerText) || text(node.longBylineText),
      album: null,
      durationMs: clock(text(node.lengthText)),
    }))
    .filter((row) => row.title);
}

const cache = new Map();

async function searchMusic(term) {
  const key = `music:${term.toLowerCase()}`;
  if (!cache.has(key)) {
    const body = await postJson(
      MUSIC_SEARCH,
      {
        context: { client: { clientName: 'WEB_REMIX', clientVersion: MUSIC_VERSION, hl: 'en', gl: 'US' } },
        query: term,
        params: SONGS_ONLY,
      },
      {
        origin: 'https://music.youtube.com',
        referer: 'https://music.youtube.com/',
        'x-youtube-client-name': '67',
        'x-youtube-client-version': MUSIC_VERSION,
      },
    );
    cache.set(key, musicRows(body));
  }
  return cache.get(key);
}

async function searchWeb(term) {
  const key = `web:${term.toLowerCase()}`;
  if (!cache.has(key)) {
    const body = await postJson(
      WEB_SEARCH,
      { context: { client: { clientName: 'WEB', clientVersion: WEB_VERSION, hl: 'en', gl: 'US' } }, query: term },
      {
        origin: 'https://www.youtube.com',
        referer: 'https://www.youtube.com/',
        'x-youtube-client-name': '1',
        'x-youtube-client-version': WEB_VERSION,
      },
    );
    cache.set(key, webRows(body));
  }
  return cache.get(key);
}

function creditsOf(track) {
  return String(track.artist ?? '')
    .split(/,\s*|\s+&\s+/)
    .map((value) => flat(value))
    .filter(Boolean);
}

/**
 * A Music row's title is already the song; a video's is "Channel - Song", so
 * the credit prefix is dropped only for the web fallback.
 */
function sameTitle(rowTitle, wanted, video = false) {
  const base = flat(String(wanted ?? '').replace(/\([^)]*\)/g, ' ').replace(/\s+ft\.?\s+.*$/i, ' '));
  const raw = video ? songOfTitle(rowTitle) : String(rowTitle ?? '');
  const title = flat(raw.replace(/\([^)]*\)/g, ' ').replace(/\s+ft\.?\s+.*$/i, ' '));
  if (!base || !title) return false;
  return title === base || title.startsWith(`${base} `) || base.startsWith(`${title} `);
}

function sameArtist(rowArtist, credits) {
  const by = flat(rowArtist).replace(/\s*-\s*topic$/, '');
  if (!by) return false;
  return credits.some((credit) => by.includes(credit) || credit.includes(by));
}

function durationAgrees(wantedMs, haveMs) {
  if (!wantedMs || !haveMs) return true;
  return Math.abs(wantedMs - haveMs) <= DURATION_TOLERANCE;
}

function pick(rows, track, credits, video = false) {
  return rows.find(
    (row) =>
      sameTitle(row.title, track.title, video) &&
      sameArtist(row.artist, credits) &&
      durationAgrees(track.durationMs, row.durationMs),
  );
}

async function enrich(file) {
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tracks = payload.tracks ?? payload.playlist?.tracks ?? [];
  if (!Array.isArray(tracks) || tracks.length === 0) {
    console.log(`${file}: no tracks, skipped`);
    return;
  }

  let matched = 0;
  let skipped = 0;
  const misses = [];

  for (const track of tracks) {
    // Songs Anniefy already streams need nothing, and a second run must not
    // re-query what the first one attached.
    if (track.audioUrl) {
      skipped += 1;
      continue;
    }
    if (track.source === 'ytmusic' || /music\.youtube\.com|youtube\.com\/watch/.test(track.externalUrl ?? '')) {
      matched += 1;
      continue;
    }

    const credits = creditsOf(track);
    const base = String(track.title ?? '').replace(/\([^)]*\)/g, ' ').trim();
    const query = `${String(track.artist ?? '').split(',')[0].trim()} ${base}`.trim();
    if (!query) {
      misses.push(`${track.title} — no searchable title`);
      continue;
    }

    let hit = null;
    let via = 'music';
    try {
      hit = pick(await searchMusic(query), track, credits);
      if (!hit) {
        via = 'web';
        hit = pick(await searchWeb(`${query} official`), track, credits, true);
      }
    } catch (error) {
      misses.push(`${track.title} — ${error.message}`);
      continue;
    }

    if (!hit) {
      misses.push(`${track.title} — ${track.artist}`);
      continue;
    }

    // The song now lives in YouTube's catalogue: same identity a search result
    // gets, so the two deduplicate instead of appearing twice.
    track.id = `ytmusic:${hit.videoId}`;
    track.source = 'ytmusic';
    track.sourceId = hit.videoId;
    track.permalink = `https://music.youtube.com/watch?v=${hit.videoId}`;
    track.externalUrl = `https://www.youtube.com/watch?v=${hit.videoId}`;
    track.license = `${
      via === 'music' ? 'YouTube Music' : 'YouTube'
    } · full song in YouTube’s official player`;
    if (!track.durationMs && hit.durationMs) track.durationMs = hit.durationMs;
    if (!track.album && hit.album) track.album = hit.album;
    matched += 1;
  }

  // The catalogue can list the same recording twice ("Just Keep Watching" and
  // its "From F1 The Movie" single). One song, one row.
  const seen = new Set();
  const unique = tracks.filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
  const duplicates = tracks.length - unique.length;
  if (duplicates > 0) {
    if (Array.isArray(payload.tracks)) payload.tracks = unique;
    if (payload.playlist) payload.playlist.tracks = unique;
    if (typeof payload.total === 'number') payload.total = unique.length;
  }

  fs.writeFileSync(file, `${JSON.stringify(payload, null, 1)}\n`);
  console.log(
    `${file}: ${matched}/${tracks.length} play in YouTube’s player (${skipped} already streamed here${
      duplicates > 0 ? `, ${duplicates} duplicate removed` : ''
    })`,
  );
  if (misses.length > 0) {
    console.log(`  no match (${misses.length}):`);
    for (const miss of misses) console.log(`    ${miss}`);
  }
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.log('Usage: node scripts/build-ytmusic-links.mjs <playlist.json> [more.json]');
  process.exit(1);
}
for (const file of files) await enrich(file);
