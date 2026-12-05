// Adds a legal 30-second preview (Apple's public iTunes Search API) to imported
// Spotify tracks that have no full independent upload, so every track in the
// playlist can be heard here. Never touches tracks that already play in full.
// Usage: node scripts/add-previews.mjs [--write]
import fs from 'node:fs';

const FILE = 'src/data/cafe.json';
const WRITE = process.argv.includes('--write');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STOP = new Set(['the','a','an','and','of','feat','ft','featuring','with','con','remaster','remastered','version','edit','radio','mix','original','official','explicit','deluxe','bonus','track']);
const normalize = (v) => (v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (v) => normalize(v).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
const coverage = (want, have) => (want.length ? want.filter((t) => have.has(t)).length / want.length : 0);
/** Alternative versions are never substituted for the original song. */
const ALT = /\b(remix|live|karaoke|instrumental|cover|sped up|slowed|nightcore|8d|tribute)\b/;

async function search(term, attempt = 0) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=25`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const text = await res.text();
  try {
    const body = JSON.parse(text);
    return Array.isArray(body.results) ? body.results : [];
  } catch {
    // Apple answers plain text when the rate limit trips; back off and retry.
    if (attempt >= 2) return [];
    await wait(4000 * (attempt + 1));
    return search(term, attempt + 1);
  }
}

async function getJson(url, attempt = 0) {
  const res = await fetch(url);
  if (!res.ok) return [];
  const text = await res.text();
  try {
    const body = JSON.parse(text);
    return Array.isArray(body.results) ? body.results : [];
  } catch {
    // Apple answers plain text when the rate limit trips; back off and retry.
    if (attempt >= 2) return [];
    await wait(4000 * (attempt + 1));
    return getJson(url, attempt + 1);
  }
}

/** Fallback: resolve the artist, then read their whole song list. */
async function artistCatalogue(name) {
  const artists = await getJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=5`,
  );
  const wanted = normalize(name);
  const artist = artists.find((entry) => normalize(entry.artistName) === wanted)
    ?? artists.find((entry) => normalize(entry.artistName).includes(wanted));
  if (!artist?.artistId) return [];
  await wait(700);
  return getJson(
    `https://itunes.apple.com/lookup?id=${artist.artistId}&entity=song&limit=200`,
  );
}

/** Only accept an exact-title, same-artist official preview. */
function score(track, result) {
  if (!result?.previewUrl || !result.trackName) return 0;
  const wantTitle = tokens(track.title);
  const candTitle = normalize(result.trackName);
  const candTokens = new Set(tokens(result.trackName));
  if (!wantTitle.length) return 0;
  const exact = normalize(track.title) === candTitle;
  if (!exact && coverage(wantTitle, candTokens) < 0.9) return 0;
  if (ALT.test(candTitle) && !ALT.test(normalize(track.title))) return 0;

  const artist = normalize((track.artist || '').split(',')[0]);
  const candArtist = normalize(result.artistName);
  if (!artist) return 0;
  if (!(candArtist === artist || candArtist.includes(artist) || artist.includes(candArtist))) return 0;

  return exact ? 2 : 1;
}

const payload = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const target = payload.playlist.tracks.filter((track) => !track.playable);
console.log(`Finding official previews for ${target.length} of ${payload.playlist.tracks.length} tracks…\n`);

let added = 0;
for (const [index, track] of target.entries()) {
  const artist = (track.artist || '').split(',')[0].trim();
  const plainTitle = track.title.replace(/\s*[([].*$/, '').trim();
  const queries = [`${artist} ${track.title}`, `${track.title} ${artist}`, `${artist} ${plainTitle}`, `${plainTitle} ${artist}`];

  let best = null;
  for (const query of queries) {
    if (best) break;
    try {
      for (const result of await search(query)) {
        const value = score(track, result);
        if (value > 0 && (!best || value > best.value)) best = { result, value };
      }
    } catch {
      // A failed lookup leaves the track with its Spotify link only.
    }
    await wait(900);
    if (best && best.value === 2) break;
  }

  if (!best) {
    try {
      for (const result of await artistCatalogue(artist)) {
        const value = score(track, result);
        if (value > 0 && (!best || value > best.value)) best = { result, value };
      }
    } catch {
      // Keep the Spotify link when the fallback lookup fails.
    }
  }

  if (best) {
    track.preview = true;
    track.audioUrl = best.result.previewUrl;
    track.playable = true;
    track.license = '30-second official preview via Apple Music — full song on Spotify';
    track.attribution = best.result.artistName;
    if (!track.art && best.result.artworkUrl100) {
      track.art = best.result.artworkUrl100.replace('100x100', '600x600');
    }
    added += 1;
    console.log(`✓ ${track.title} — ${track.artist}\n    → ${best.result.trackName} / ${best.result.artistName}`);
  } else {
    console.log(`· ${track.title} — ${track.artist}  (no preview found)`);
  }
  if (index % 10 === 0) console.log(`  …${index + 1}/${target.length}`);
}

payload.matched = payload.playlist.tracks.filter((track) => track.playable).length;
payload.previewed = payload.playlist.tracks.filter((track) => track.preview).length;
const baseDescription = payload.playlist.description.replace(/\s*Every track.*$/, '').replace(/\.$/, '');
payload.playlist.description = `${baseDescription}. Every track is audible here: full independent uploads where they exist, otherwise an official 30-second preview.`;
payload.updatedAt = new Date().toISOString();
console.log(`\n${added} previews added — ${payload.playlist.tracks.length - payload.matched} tracks still open only on Spotify`);

if (WRITE) {
  fs.writeFileSync(FILE, `${JSON.stringify(payload, null, 1)}\n`);
  console.log(`✓ wrote ${FILE}`);
} else {
  console.log('Dry run — pass --write to update the file.');
}
