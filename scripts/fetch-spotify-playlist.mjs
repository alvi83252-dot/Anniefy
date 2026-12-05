// One-off: pull the full "Cafe" Spotify playlist (all 98 tracks) into seed JSON.
// Usage: SPOTIFY_TOKEN=... node scripts/fetch-spotify-playlist.mjs
import fs from 'node:fs';

const TOKEN = process.env.SPOTIFY_TOKEN;
const PLAYLIST = process.env.SPOTIFY_PLAYLIST || '3HI23UgK9Vnp085nnHh8jt';
if (!TOKEN) { console.error('Set SPOTIFY_TOKEN'); process.exit(1); }

const fields = 'next,items(track(id,name,artists(name),album(name,images,release_date),duration_ms,preview_url,external_urls))';
async function page(offset) {
  const url = `https://api.spotify.com/v1/playlists/${PLAYLIST}/tracks?limit=50&offset=${offset}&fields=${encodeURIComponent(fields)}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const body = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(body));
  return body;
}

const meta = await fetch(`https://api.spotify.com/v1/playlists/${PLAYLIST}?fields=name,description,images,owner(display_name)`,
  { headers: { Authorization: `Bearer ${TOKEN}` } }).then(r => r.json());

const collected = [];
for (let offset = 0; ; offset += 50) {
  const b = await page(offset);
  collected.push(...(b.items || []));
  if (!b.next || b.items.length === 0) break;
}

const tracks = collected.map(x => x && x.track).filter(Boolean).map(t => ({
  title: t.name,
  artist: t.artists.map(a => a.name).join(', '),
  album: t.album?.name ?? '',
  art: t.album?.images?.[0]?.url ?? null,
  year: (t.album?.release_date || '').slice(0, 4),
  ms: t.duration_ms,
  preview: t.preview_url || null,
  spotifyUrl: t.external_urls?.spotify ?? null,
  spotifyId: t.id,
}));

fs.mkdirSync('scripts/seed', { recursive: true });
fs.writeFileSync('scripts/seed/spotify-cafe.json', JSON.stringify({
  source: 'spotify',
  importedAt: new Date().toISOString(),
  playlist: { id: PLAYLIST, name: meta.name, description: meta.description, owner: meta.owner?.display_name, image: meta.images?.[0]?.url ?? null },
  tracks,
}, null, 1));

console.log('playlist:', meta.name, '| owner:', meta.owner?.display_name, '| tracks:', tracks.length,
  '| previews:', tracks.filter(t => t.preview).length);
console.log(tracks.slice(0, 4).map(t => `${t.title} — ${t.artist}`).join('\n'));
