// Builds src/data/catalog.json from the free Audius API so Anniefy has an
// instant, offline-safe home feed. Run: npm run seed:catalog
import fs from 'node:fs';

const APP = 'Anniefy';
const API = 'https://api.audius.co';
const OUT = 'src/data/catalog.json';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GENRE_VALUES = [
  'Pop', 'Hip-Hop/Rap', 'R&B/Soul', 'Rock', 'Electronic', 'Classical',
  'Jazz', 'Alternative', 'Afrobeats', 'Lo-Fi', 'Instrumental',
];

const art = (artwork) =>
  artwork?.['480x480'] || artwork?.['1000x1000'] || artwork?.['150x150'] || null;

function toTrack(t) {
  if (!t?.id || t.is_delete) return null;
  const streamable = t.is_streamable !== false && t.access?.stream !== false;
  return {
    id: `audius:${t.id}`,
    source: 'audius',
    sourceId: t.id,
    title: (t.title || 'Untitled').trim(),
    artist: t.user?.name?.trim() || 'Unknown artist',
    artistId: t.user?.id ? `audius:${t.user.id}` : null,
    album: t.playlist_name ?? null,
    albumId: t.playlist_id ?? null,
    art: art(t.artwork),
    durationMs: Math.round((t.duration ?? 0) * 1000),
    genre: t.genre ?? null,
    mood: t.mood ?? null,
    year: (t.release_date ?? '').slice(0, 4) || null,
    license: 'Artist-uploaded · Audius',
    attribution: t.user?.name ?? null,
    permalink: t.permalink ? `https://audius.co${t.permalink}` : null,
    externalUrl: null,
    audioUrl: streamable ? `${API}/v1/tracks/${t.id}/stream?app_name=${APP}` : null,
    playable: streamable,
  };
}

function toPlaylist(p) {
  if (!p?.id || p.is_delete || p.is_private) return null;
  const tracks = (p.tracks ?? []).map(toTrack).filter(Boolean);
  return {
    id: `audius:${p.id}`,
    name: (p.playlist_name || 'Untitled playlist').trim(),
    description: p.description ?? '',
    cover: art(p.artwork) ?? tracks.find((t) => t.art)?.art ?? null,
    tracks,
    isPublic: true,
    ownerId: null,
    kind: 'audius',
    provider: p.user?.name ? `Audius · ${p.user.name}` : 'Audius',
    externalUrl: p.permalink ? `https://audius.co${p.permalink}` : null,
    createdAt: 0,
    updatedAt: 0,
  };
}

async function get(path) {
  const url = `${API}${path}${path.includes('?') ? '&' : '?'}app_name=${APP}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

const tracks = new Map();
const add = (list) => {
  for (const raw of list ?? []) {
    const track = toTrack(raw);
    if (track?.playable) tracks.set(track.id, track);
  }
};

console.log('· trending (week / month / underground)');
add((await get('/v1/tracks/trending?time=week&limit=36')).data);
add((await get('/v1/tracks/trending?time=month&limit=36')).data);
add((await get('/v1/tracks/trending/underground?limit=24')).data);

for (const genre of GENRE_VALUES) {
  console.log('· genre', genre);
  try {
    add((await get(`/v1/tracks/trending?time=month&limit=14&genre=${encodeURIComponent(genre)}`)).data);
  } catch (error) {
    console.log('  skipped:', error.message);
  }
  await wait(120);
}

console.log('· editorial playlists');
const playlists = [];
try {
  const trendingPlaylists = (await get('/v1/playlists/trending?time=week&limit=12')).data ?? [];
  for (const summary of trendingPlaylists) {
    await wait(120);
    try {
      const detail = (await get(`/v1/playlists/${summary.id}`)).data?.[0];
      const playlist = toPlaylist(detail ?? summary);
      if (playlist && playlist.tracks.length >= 3) {
        playlists.push(playlist);
        for (const track of playlist.tracks) if (track.playable) tracks.set(track.id, track);
      }
    } catch (error) {
      console.log('  playlist skipped:', summary.id, error.message);
    }
    if (playlists.length >= 8) break;
  }
} catch (error) {
  console.log('  playlists unavailable:', error.message);
}

console.log('· artist profiles');
const artistIds = [...new Set([...tracks.values()].map((t) => t.artistId).filter(Boolean))].slice(0, 28);
const artists = [];
for (const id of artistIds) {
  try {
    const user = (await get(`/v1/users/${id.split(':')[1]}`)).data;
    if (user?.id) {
      artists.push({
        id: `audius:${user.id}`,
        source: 'audius',
        sourceId: user.id,
        name: user.name?.trim() || 'Unknown artist',
        avatar: art(user.profile_picture),
        cover: art(user.cover_photo),
        bio: user.bio ?? null,
        followers: user.follower_count ?? 0,
        trackCount: user.track_count ?? 0,
        permalink: user.handle ? `https://audius.co/${user.handle}` : null,
      });
    }
  } catch {
    // Skip artists whose profile cannot be fetched.
  }
  await wait(90);
}

const payload = {
  generatedAt: new Date().toISOString(),
  source: 'Audius (artist-uploaded, independently licensed music)',
  tracks: [...tracks.values()],
  artists,
  playlists,
};

fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(payload, null, 1)}\n`);
console.log(`\n✓ ${OUT}: ${payload.tracks.length} tracks, ${payload.artists.length} artists, ${payload.playlists.length} playlists`);
