// Turns the exported Spotify playlist (scripts/seed/spotify-cafe.json) into
// src/data/cafe.json, matching each track to a legitimately playable upload.
// Run once: npm run seed:cafe
import fs from 'node:fs';

const APP = 'Anniefy';
const API = 'https://api.audius.co';
const OUT = 'src/data/cafe.json';
const MIN = Number(process.env.MIN_SCORE || 0.78);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STOP = new Set(['the','a','an','and','of','feat','ft','featuring','with','remaster','remastered','version','edit','radio','mix','original','official']);
const normalize = (v) => (v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (v) => normalize(v).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
const coverage = (want, have) => (want.length ? want.filter((t) => have.has(t)).length / want.length : 0);

function score(input, candidate) {
  const wantTitle = tokens(input.title);
  const wantArtist = tokens((input.artist || '').split(',')[0]);
  if (!wantTitle.length) return 0;
  const candTitle = new Set(tokens(candidate.title));
  const candArtist = new Set(tokens(candidate.artist || candidate.user?.name));
  const combined = new Set([...candTitle, ...candArtist]);
  const titleScore = coverage(wantTitle, combined);
  const artistScore = coverage(wantArtist, combined);
  if (wantArtist.length && artistScore < 0.5) return 0;
  if (titleScore < 0.7) return 0;
  return Number((titleScore * 0.65 + artistScore * 0.35).toFixed(3));
}

const art = (artwork) => artwork?.['480x480'] || artwork?.['150x150'] || artwork?.['1000x1000'] || null;

function toTrack(t) {
  if (!t?.id) return null;
  const streamable = t.is_streamable !== false && t.access?.stream !== false;
  return {
    id: `audius:${t.id}`, source: 'audius', sourceId: t.id,
    title: (t.title || 'Untitled').trim(), artist: t.user?.name?.trim() || 'Unknown artist',
    artistId: t.user?.id ? `audius:${t.user.id}` : null,
    album: t.playlist_name ?? null, albumId: t.playlist_id ?? null,
    art: art(t.artwork), durationMs: Math.round((t.duration ?? 0) * 1000),
    genre: t.genre ?? null, mood: t.mood ?? null, year: (t.release_date ?? '').slice(0, 4) || null,
    license: 'Artist-uploaded · Audius', attribution: t.user?.name ?? null,
    permalink: t.permalink ? `https://audius.co${t.permalink}` : null,
    externalUrl: null,
    audioUrl: streamable ? `${API}/v1/tracks/${t.id}/stream?app_name=${APP}` : null,
    playable: streamable,
  };
}

const seed = JSON.parse(fs.readFileSync('scripts/seed/spotify-cafe.json', 'utf8'));
const out = [];
let matched = 0;

for (const [index, sp] of seed.tracks.entries()) {
  const stub = {
    id: `spotify:${sp.spotifyId}`,
    source: 'spotify',
    sourceId: sp.spotifyId,
    title: sp.title,
    artist: sp.artist,
    artistId: null,
    album: sp.album || null,
    albumId: null,
    art: sp.art ?? null,
    durationMs: sp.ms ?? 0,
    genre: null,
    mood: null,
    year: sp.year || null,
    license: 'Metadata from Spotify — audio not licensed here',
    attribution: sp.artist,
    permalink: null,
    externalUrl: sp.spotifyUrl ?? null,
    audioUrl: null,
    playable: false,
  };

  try {
    const url = `${API}/v1/tracks/search?app_name=${APP}&query=${encodeURIComponent(sp.title + ' ' + sp.artist.split(',')[0])}&limit=8`;
    const res = await fetch(url);
    const data = (await res.json()).data ?? [];
    const ranked = data
      .map((candidate) => ({ candidate, value: score(sp, candidate) }))
      .filter((entry) => entry.value >= MIN)
      .sort((a, b) => b.value - a.value);
    const best = ranked[0] ? toTrack(ranked[0].candidate) : null;
    if (best?.playable) {
      out.push({ ...best, externalUrl: stub.externalUrl, art: best.art ?? stub.art, album: best.album ?? stub.album });
      matched += 1;
      console.log(`✓ ${sp.title} — ${sp.artist}  →  ${best.title} / ${best.artist}`);
    } else {
      out.push(stub);
      console.log(`· ${sp.title} — ${sp.artist}  (no independent upload)`);
    }
  } catch (error) {
    out.push(stub);
    console.log(`! ${sp.title} — ${sp.artist}  (${error.message})`);
  }

  if (index % 10 === 0) console.log(`  …${index + 1}/${seed.tracks.length}`);
  await wait(150);
}

const payload = {
  generatedAt: new Date().toISOString(),
  playlist: {
    id: `spotify:${seed.playlist.id}`,
    name: seed.playlist.name,
    description: `${seed.playlist.description || ''}${seed.playlist.description ? ' · ' : ''}Imported from Spotify · ${seed.playlist.owner ?? ''}`.trim(),
    cover: seed.playlist.image ?? out.find((t) => t.art)?.art ?? null,
    tracks: out,
    isPublic: true,
    ownerId: null,
    kind: 'imported',
    provider: `Spotify import · ${seed.playlist.owner ?? 'Spotify'}`,
    externalUrl: `https://open.spotify.com/playlist/${seed.playlist.id}`,
    createdAt: 0,
    updatedAt: 0,
  },
  total: out.length,
  matched,
};

fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(payload, null, 1)}\n`);
console.log(`\n✓ ${OUT}: ${matched}/${out.length} tracks matched to playable uploads`);
