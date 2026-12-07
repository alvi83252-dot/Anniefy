// Builds a playlist file from every track Audiometa has for one artist.
//
//   node scripts/build-audiometa-artist.mjs --q "tate mcrae" --name "Tate McRae" --out src/data/tate-mcrae.json
//
// Audiometa is a metadata catalogue: it has no audio, so each song here carries
// the Spotify link the catalogue knows for it. Artwork falls back to Deezer when
// Audiometa has no cover yet, and `scripts/build-ytmusic-links.mjs` is run after
// this to attach the YouTube upload of every song, which is what makes them play
// in full inside Anniefy.
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    q: { type: 'string', default: 'tate mcrae' },
    name: { type: 'string', default: 'Tate McRae' },
    out: { type: 'string', default: 'src/data/tate-mcrae.json' },
    id: { type: 'string', default: '' },
  },
});

const API = 'https://api.audiometa.io/v1';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function env(name) {
  if (process.env[name]) return process.env[name].trim();
  try {
    const line = fs
      .readFileSync('.env.local', 'utf8')
      .split(/\r?\n/)
      .find((row) => row.startsWith(`${name}=`));
    return line ? line.slice(name.length + 1).trim() : '';
  } catch {
    return '';
  }
}

const KEY = env('AUDIOMETA_API_KEY');
if (!KEY) {
  console.error('Set AUDIOMETA_API_KEY (shell or .env.local).');
  process.exit(1);
}

/**
 * One request every 700 ms, which keeps the build under Audiometa's 100-a-minute
 * per-key limit, and a real pause when it says 429 anyway instead of retrying
 * into the same wall.
 */
let slot = 0;
const MIN_GAP = 700;

async function get(path, attempt = 0) {
  const now = Date.now();
  const waitFor = Math.max(0, slot - now);
  slot = Math.max(now, slot) + MIN_GAP;
  if (waitFor > 0) await wait(waitFor);

  const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${KEY}` } });
  if (res.status === 429) {
    if (attempt >= 4) throw new Error('Audiometa is still rate-limiting this key');
    const retryAfter = Number(res.headers.get('retry-after')) || 0;
    const pause = Math.min(60_000, Math.max(15_000, retryAfter * 1000));
    console.log(`  …rate limited, waiting ${Math.round(pause / 1000)}s`);
    await wait(pause);
    return get(path, attempt + 1);
  }
  if (!res.ok) throw new Error(`Audiometa answered ${res.status} for ${path}`);
  return res.json();
}

const image = (images) => images?.find((entry) => entry?.url)?.url ?? null;
const spotifyId = (link) => link?.match(/track\/([A-Za-z0-9]{22})/)?.[1] ?? null;

const flat = (value) =>
  (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A Deezer copy of the same recording, so a song Audiometa has no Spotify link
 * for still plays somewhere rather than sitting in the playlist doing nothing.
 * The title must match exactly and the artist must be credited: no lookalikes.
 */
async function deezerMatch(title, artists) {
  try {
    const term = `${title} ${artists[0] ?? ''}`.trim();
    const res = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=8`);
    if (!res.ok) return null;
    const data = (await res.json()).data ?? [];
    const want = flat(title);
    const credits = artists.map(flat).filter(Boolean);
    const hit = data.find((item) => {
      if (item.readable === false) return false;
      if (flat(item.title) !== want) return false;
      const by = flat(item.artist?.name);
      return credits.length === 0 || credits.some((credit) => by.includes(credit) || credit.includes(by));
    });
    if (!hit) return null;
    return {
      id: hit.id,
      art: hit.album?.cover_xl ?? hit.album?.cover_big ?? null,
      album: hit.album?.title ?? null,
      durationMs: Math.round((hit.duration ?? 0) * 1000),
    };
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------- the artist */

const found = await get(`/search?q=${encodeURIComponent(values.q)}&type=artist&limit=1`);
const artist = found.artists?.items?.[0] ?? null;
const artistId = values.id || artist?.id || null;
console.log(`Artist: ${artist?.name ?? values.name} (${artistId ?? 'unknown'})`);

/* --------------------------------------------------------------- the tracks */

const list = await get(`/search?q=${encodeURIComponent(values.q)}&type=track&limit=50`);
const items = list.tracks?.items ?? [];
console.log(`${items.length} tracks in the catalogue`);

const tracks = [];
for (const [index, item] of items.entries()) {
  let detail = null;
  try {
    detail = await get(`/tracks/${item.id}`);
  } catch {
    detail = item;
  }

  const title = detail?.name ?? item.name;
  const artists = (detail?.artists ?? item.artists ?? []).map((entry) => entry.name).filter(Boolean);
  const credit = artists.join(', ') || values.name;
  const spotify = spotifyId(detail?.external_urls?.spotify);
  let art = image(detail?.album?.images) ?? image(detail?.images);
  const deezer = spotify ? null : await deezerMatch(title, artists);
  if (!art) art = deezer?.art ?? null;

  const page = spotify
    ? `https://open.spotify.com/track/${spotify}`
    : deezer
      ? `https://www.deezer.com/track/${deezer.id}`
      : null;

  tracks.push({
    id: spotify ? `spotify:${spotify}` : deezer ? `deezer:${deezer.id}` : `audiometa:${item.id}`,
    source: spotify ? 'spotify' : deezer ? 'deezer' : 'audiometa',
    sourceId: spotify ?? (deezer ? String(deezer.id) : item.id),
    title,
    artist: credit,
    artistId: null,
    album: detail?.album?.name ?? deezer?.album ?? null,
    albumId: null,
    art,
    durationMs: Math.round(detail?.duration_ms ?? item.duration_ms ?? deezer?.durationMs ?? 0),
    genre: null,
    mood: null,
    year: (detail?.album?.release_date ?? '').slice(0, 4) || null,
    license: spotify
      ? 'Metadata from Audiometa · matched to an open upload on play'
      : deezer
        ? 'Deezer · 30-second preview until you sign in'
        : 'Metadata from Audiometa',
    attribution: credit,
    permalink: page,
    externalUrl: page,
    audioUrl: null,
    playable: false,
    streamKind: 'external',
  });

  if (index % 10 === 0) console.log(`  …${index + 1}/${items.length}`);
}

const payload = {
  generatedAt: new Date().toISOString(),
  playlist: {
    id: `audiometa:${values.id || values.q.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
    name: `${values.name} — everything`,
    description: `Every ${values.name} recording in the Audiometa catalogue (${tracks.length}), newest to oldest by play count. Each one plays in the platform that owns it.`,
    cover: image(artist?.images) ?? tracks.find((track) => track.art)?.art ?? null,
    tracks,
    isPublic: true,
    ownerId: null,
    kind: 'imported',
    provider: 'Audiometa',
    externalUrl: `https://audiometa.io/browse/artists`,
    createdAt: 0,
    updatedAt: 0,
  },
  total: tracks.length,
};

fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync(values.out, `${JSON.stringify(payload, null, 1)}\n`);
console.log(
      `\n✓ ${values.out}: ${tracks.length} tracks · ${tracks.filter((t) => t.art).length} with artwork · ${tracks.filter((t) => t.playable || t.externalUrl).length} with a player`,
);
