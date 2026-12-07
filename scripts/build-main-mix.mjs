// Builds src/data/main-mix.json from the playlist the listener calls her car
// mix: every song in it, with a full independent upload where one honestly
// exists, and Spotify's official player everywhere else.
//
//   node scripts/build-main-mix.mjs
//
// Metadata and artwork come from Audiometa (AUDIOMETA_API_KEY, read from the
// shell or .env.local); playable audio is looked up on Audius. Both are only
// queried for the songs that need it, and the file is written once at the end.
import fs from 'node:fs';

const PLAYLIST = process.env.SPOTIFY_PLAYLIST || '6NqDmJD0ow14hF6pmMW4KY';
const OUT = 'src/data/main-mix.json';
const AM_API = 'https://api.audiometa.io/v1';
const AUDIUS = 'https://api.audius.co';
const APP = 'Anniefy';
const MIN_SCORE = Number(process.env.MIN_SCORE || 0.78);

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

const AM_KEY = env('AUDIOMETA_API_KEY');
if (!AM_KEY) console.error('No AUDIOMETA_API_KEY — artwork and Spotify links will be missing.');

/* ---------------------------------------------------------------- matching */

const STOP = new Set(['the','a','an','and','of','feat','ft','featuring','with','remaster','remastered','version','edit','radio','mix','original','official','explicit','deluxe','bonus','track']);
const normalize = (v) => (v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (v) => normalize(v).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
const coverage = (want, have) => (want.length ? want.filter((t) => have.has(t)).length / want.length : 0);

/** Strict: same title and a real artist signal, or nothing. */
function score(input, candidate) {
  const wantTitle = tokens(input.title);
  const wantArtist = tokens((input.artist || '').split(',')[0]);
  if (!wantTitle.length) return 0;
  const candTitle = new Set(tokens(candidate.title));
  const candArtist = new Set(tokens(candidate.artist || candidate.user?.name));
  const combined = new Set([...candTitle, ...candArtist]);
  const titleScore = coverage(wantTitle, combined);
  const artistScore = coverage(wantArtist, candArtist);
  if (wantArtist.length && artistScore < 0.5) return 0;
  if (titleScore < 0.7) return 0;
  const exact = normalize(candidate.title) === normalize(input.title) ? 0.1 : 0;
  return Number((titleScore * 0.65 + artistScore * 0.35 + exact).toFixed(3));
}

/* ---------------------------------------------------------------- providers */

async function spotifyPlaylist(id) {
  const res = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; Anniefy/1.0)' },
  });
  if (!res.ok) throw new Error(`Spotify answered ${res.status}`);
  const html = await res.text();
  const raw = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw new Error('Spotify did not return the playlist');
  const entity = JSON.parse(raw).props.pageProps.state.data.entity;
  return {
    id: entity.id,
    name: entity.name,
    owner: entity.subtitle ?? null,
    cover: entity.coverArt?.sources?.find((s) => s.width >= 300)?.url ?? entity.coverArt?.sources?.[0]?.url ?? null,
    tracks: entity.trackList.map((track) => ({
      title: track.title,
      artist: track.subtitle,
      ms: track.duration,
      spotifyId: track.uri.replace('spotify:track:', ''),
    })),
  };
}

async function audiometa(path, params = {}) {
  if (!AM_KEY) return null;
  // The proxy only exists on a deployment; the build talks to the API directly.
  const url = path === '/search'
    ? `${AM_API}/search?${new URLSearchParams(params).toString()}`
    : `${AM_API}${path}`;
  const upstream = await fetch(url, { headers: { authorization: `Bearer ${AM_KEY}` } });
  if (!upstream.ok) throw new Error(`Audiometa answered ${upstream.status}`);
  return upstream.json();
}

const firstImage = (images) => images?.find((image) => image?.url)?.url ?? null;

/**
 * The same recording on Audiometa: artwork, album and the Spotify track id.
 * Its search is a title index, so the artist is only used to pick the right
 * copy out of the results — asking for "title artist" matches nothing.
 */
async function enrich(track) {
  if (!AM_KEY) return null;
  try {
    const body = await audiometa('/search', { q: track.title, type: 'track', limit: '10' });
    const items = body?.tracks?.items ?? [];
    const ranked = items
      .map((item) => ({
        item,
        value: score(track, { title: item.name, artist: (item.artists ?? []).map((a) => a.name).join(', ') }),
      }))
      .filter((entry) => entry.value >= 0.7)
      .sort((a, b) => b.value - a.value);
    if (!ranked[0]?.item?.id) return null;
    const detail = await audiometa(`/tracks/${ranked[0].item.id}`);
    return {
      art: firstImage(detail?.album?.images) ?? firstImage(detail?.images),
      album: detail?.album?.name ?? null,
      year: (detail?.album?.release_date ?? '').slice(0, 4) || null,
      spotify: detail?.external_urls?.spotify ?? null,
      bpm: detail?.audio_features?.tempo ?? null,
    };
  } catch {
    return null;
  }
}

/** Covers Deezer always has, for songs Audiometa is still missing. */
async function deezerArt(track) {
  try {
    const term = `${track.title} ${(track.artist || '').split(',')[0]}`.trim();
    const res = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=5`);
    if (!res.ok) return null;
    const data = (await res.json()).data ?? [];
    const ranked = data
      .map((item) => ({
        item,
        value: score(track, { title: item.title, artist: item.artist?.name }),
      }))
      .filter((entry) => entry.value >= 0.7)
      .sort((a, b) => b.value - a.value);
    const hit = ranked[0]?.item;
    if (!hit) return null;
    return {
      art: hit.album?.cover_xl ?? hit.album?.cover_big ?? null,
      album: hit.album?.title ?? null,
      year: null,
      spotify: null,
    };
  } catch {
    return null;
  }
}

const audiusArt = (artwork) => artwork?.['480x480'] || artwork?.['150x150'] || artwork?.['1000x1000'] || null;

function audiusTrack(t) {
  const streamable = t.is_streamable !== false && t.access?.stream !== false;
  if (!streamable) return null;
  return {
    id: `audius:${t.id}`,
    source: 'audius',
    sourceId: t.id,
    title: (t.title || 'Untitled').trim(),
    artist: t.user?.name?.trim() || 'Unknown artist',
    artistId: t.user?.id ? `audius:${t.user.id}` : null,
    album: t.playlist_name ?? null,
    albumId: t.playlist_id ?? null,
    art: audiusArt(t.artwork),
    durationMs: Math.round((t.duration ?? 0) * 1000),
    genre: t.genre ?? null,
    mood: t.mood ?? null,
    year: (t.release_date ?? '').slice(0, 4) || null,
    license: 'Artist-uploaded · Audius',
    attribution: t.user?.name ?? null,
    permalink: t.permalink ? `https://audius.co${t.permalink}` : null,
    externalUrl: null,
    audioUrl: `${AUDIUS}/v1/tracks/${t.id}/stream?app_name=${APP}`,
    playable: true,
    streamKind: 'full',
  };
}

async function audiusMatch(track) {
  try {
    const url = `${AUDIUS}/v1/tracks/search?app_name=${APP}&query=${encodeURIComponent(`${track.title} ${(track.artist || '').split(',')[0]}`)}&limit=8`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()).data ?? [];
    const ranked = data
      .map((candidate) => ({
        candidate,
        value: score(track, { title: candidate.title, artist: candidate.user?.name }),
      }))
      .filter((entry) => entry.value >= MIN_SCORE)
      .sort((a, b) => b.value - a.value);
    return ranked[0] ? audiusTrack(ranked[0].candidate) : null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------- build */

const list = await spotifyPlaylist(PLAYLIST);
console.log(`Spotify · ${list.name} by ${list.owner} · ${list.tracks.length} songs`);

const out = [];
let matched = 0;

for (const [index, song] of list.tracks.entries()) {
  let meta = await enrich(song);
  await wait(AM_KEY ? 650 : 0);
  if (!meta?.art) meta = (await deezerArt(song)) ?? meta;
  const upload = await audiusMatch(song);
  await wait(150);

  const spotifyId = meta?.spotify?.match(/track\/([A-Za-z0-9]{22})/)?.[1] ?? song.spotifyId;
  const spotifyPage = `https://open.spotify.com/track/${spotifyId}`;

  const stub = {
    id: `spotify:${spotifyId}`,
    source: 'spotify',
    sourceId: spotifyId,
    title: song.title,
    artist: song.artist,
    artistId: null,
    album: meta?.album ?? null,
    albumId: null,
    art: meta?.art ?? null,
    durationMs: song.ms ?? 0,
    genre: null,
    mood: null,
    year: meta?.year ?? null,
    license: 'Spotify · matched to an open upload on play',
    attribution: song.artist,
    permalink: null,
    externalUrl: spotifyPage,
    audioUrl: null,
    playable: false,
    streamKind: 'external',
  };

  if (upload) {
    out.push({
      ...upload,
      // Keep the Spotify page so the row can still open the original release.
      externalUrl: spotifyPage,
      art: upload.art ?? stub.art ?? null,
      album: upload.album ?? stub.album,
      year: upload.year ?? stub.year,
    });
    matched += 1;
    console.log(`✓ ${song.title} — ${song.artist}  →  ${upload.title} / ${upload.artist}`);
  } else {
    out.push(stub);
    console.log(`· ${song.title} — ${song.artist}  →  Spotify player${meta?.art ? '' : ' (no artwork)'}${meta?.album ? ` · ${meta.album}` : ''}`);
  }

  if (index % 10 === 0) console.log(`  …${index + 1}/${list.tracks.length}`);
}

const payload = {
  generatedAt: new Date().toISOString(),
  playlist: {
    id: `spotify:${list.id}`,
    name: list.name,
    description: `Imported from Spotify · ${list.owner}. Every song in the mix: full independent uploads where they exist, otherwise Spotify's official player.`,
    cover: list.cover ?? out.find((track) => track.art)?.art ?? null,
    tracks: out,
    isPublic: true,
    ownerId: null,
    kind: 'imported',
    provider: `Spotify import · ${list.owner ?? 'Spotify'}`,
    externalUrl: `https://open.spotify.com/playlist/${list.id}`,
    createdAt: 0,
    updatedAt: 0,
  },
  total: out.length,
  matched,
};

fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(payload, null, 1)}\n`);
console.log(`\n✓ ${OUT}: ${matched}/${out.length} songs play in full from independent uploads`);
