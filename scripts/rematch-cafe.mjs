// Second-pass matcher for src/data/cafe.json: tries several Audius queries per
// track that the first pass left unplayable, so more of the Spotify playlist
// plays from legitimately uploaded audio. Safe to re-run.
// Usage: node scripts/rematch-cafe.mjs [--write]
import fs from 'node:fs';

const APP = 'Anniefy';
const API = 'https://api.audius.co';
const FILE = 'src/data/cafe.json';
const WRITE = process.argv.includes('--write');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STOP = new Set(['the','a','an','and','of','feat','ft','featuring','with','remaster','remastered','version','edit','radio','mix','original','official','explicit','deluxe','bonus','track']);
const normalize = (v) => (v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (v) => normalize(v).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
const coverage = (want, have) => (want.length ? want.filter((t) => have.has(t)).length / want.length : 0);
const art = (artwork) => artwork?.['480x480'] || artwork?.['150x150'] || artwork?.['1000x1000'] || null;

function toTrack(t) {
  if (!t?.id) return null;
  const streamable = t.is_streamable !== false && t.access?.stream !== false;
  if (!streamable) return null;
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
    audioUrl: `${API}/v1/tracks/${t.id}/stream?app_name=${APP}`,
    playable: true,
  };
}

async function search(query, limit = 20) {
  const url = `${API}/v1/tracks/search?app_name=${APP}&query=${encodeURIComponent(query)}&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const body = await res.json();
  return body.data ?? [];
}

/** Score one candidate; returns 0 unless the artist is plausibly the same act. */
function score(track, candidate) {
  const wantTitle = tokens(track.title);
  const wantArtist = tokens((track.artist || '').split(',')[0]);
  if (!wantTitle.length) return 0;
  const candTitle = new Set(tokens(candidate.title));
  const candArtist = new Set(tokens(candidate.artist || candidate.user?.name));
  const combined = new Set([...candTitle, ...candArtist]);
  const titleScore = coverage(wantTitle, combined);
  const artistScore = coverage(wantArtist, candArtist);
  // A one-word title must match exactly: "Style" must never become
  // "Style & Design Live Streamn" by an unrelated artist.
  if (wantTitle.length === 1 && normalize(candidate.title) !== normalize(track.title)) return 0;
  if (titleScore < 0.7) return 0;
  const artist = normalize((track.artist || '').split(',')[0]);
  const artistOk = wantArtist.length === 0
    || normalize(candidate.user?.name || '').includes(artist)
    || artistScore >= 0.7;
  if (!artistOk) return 0;
  // Reward near-exact title matches over loose token overlap.
  const exact = normalize(candidate.title) === normalize(track.title) ? 0.15 : 0;
  return Number((titleScore * 0.6 + artistScore * 0.25 + exact).toFixed(3));
}

const payload = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const target = payload.playlist.tracks.filter((t) => !t.playable);
console.log(`Re-matching ${target.length} of ${payload.playlist.tracks.length} Spotify tracks…\n`);

let gained = 0;
for (const [index, track] of target.entries()) {
  const artist = (track.artist || '').split(',')[0].trim();
  const queries = [
    `${track.title} ${artist}`,
    `${track.title}`,
    `${track.title} ${artist.split(' ')[0]}`,
  ];

  let best = null;
  for (const query of queries) {
    try {
      const data = await search(query);
      for (const candidate of data) {
        const value = score(track, candidate);
        const mapped = value > 0 ? toTrack(candidate) : null;
        if (mapped && (!best || value > best.value)) best = { candidate: mapped, value };
      }
    } catch {
      // A failed query just means this track keeps its Spotify link.
    }
    await wait(120);
    if (best && best.value >= 0.85) break;
  }

  if (best) {
    Object.assign(track, {
      ...best.candidate,
      externalUrl: track.externalUrl,
      art: best.candidate.art ?? track.art,
      album: best.candidate.album ?? track.album,
    });
    gained += 1;
    console.log(`✓ ${track.title} — ${track.artist}\n    → ${best.candidate.title} / ${best.candidate.artist} (${best.value})`);
  } else {
    console.log(`· ${track.title} — ${track.artist}  (no honest match)`);
  }
  if (index % 10 === 0) console.log(`  …${index + 1}/${target.length}`);
}

payload.matched = payload.playlist.tracks.filter((t) => t.playable).length;
payload.rematchedAt = new Date().toISOString();
console.log(`\n${gained} new playable matches — ${payload.matched}/${payload.playlist.tracks.length} playable`);

if (WRITE) {
  fs.writeFileSync(FILE, `${JSON.stringify(payload, null, 1)}\n`);
  console.log(`✓ wrote ${FILE}`);
} else {
  console.log('Dry run — pass --write to update the file.');
}
