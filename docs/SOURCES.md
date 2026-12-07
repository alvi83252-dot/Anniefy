# Music sources

Anniefy is a static app: there is no server that could hold a secret or proxy a
request. That single constraint decides which providers can be integrated, and
this document records the decision for each one — catalogue, access, playback
permission, cost, licence and what was actually tested.

The in-app version of this page lives at `/sources`.

## The rule

A provider is only listed as **full length verified** when a whole authorised
stream was requested and checked. A preview is badged as a preview everywhere
and is never queued as the song. If a provider needs a licence Anniefy does not
hold, its songs play in that provider's own player or are not offered at all.

Nothing is downloaded, scraped, re-hosted or proxied. The browser streams
directly from the source host, and every track keeps its licence and
attribution.

## Integrated providers

### YouTube

| | |
| --- | --- |
| Catalogue | Official videos and audio uploads, plus every public playlist (provider estimate) |
| Access | YouTube Data API v3 with a key in `VITE_YOUTUBE_API_KEY` |
| Playback | The whole song in YouTube's official embedded player; no stream is extracted |
| Cost | Free; the player's ads pay the rights holders |
| Licence | YouTube and rights-holder terms; the official player only |
| Status | **Live — provider's player, full length** |

YouTube is where the mainstream recordings usually are, in the rights holder's
own upload, so it is the one source that plays a major-label release in full
without a subscription. The Data API supplies the catalogue — search, titles,
artist, artwork, real running times and every page of a public playlist — and
the official embedded player supplies the audio. Anniefy never downloads,
extracts or re-hosts a byte of it; pulling the stream out of the player would be
the illegal version of this integration, and it is not done.

Quota shapes the design. The Data API is free up to 10,000 units a day, and one
search costs 100 of them while one playlist page costs 1. So searches are cached
for ten minutes, at most 25 results are asked for, and 80% of the quota is the
hard ceiling for search: past it YouTube reports that its allowance for the day
is used up and the other sources still answer. Playlist imports are effectively
free, so a 500-song playlist is read page by page to the end rather than
truncated — `playlistItems` is followed to its last `nextPageToken`.

Upload titles are read as `Artist - Song`, with official/lyrics/4K tags dropped,
so a video from a lyrics channel still credits the real artist while a remix or
live take keeps the words that identify it as a different recording. A YouTube
import opens as a playlist whose `Play all` hands the whole thing to YouTube's
`videoseries` player, in order, so every song plays in full. `src/lib/youtube.ts`,
`src/lib/fullPlayer.ts`, `src/pages/ImportPage.tsx`.

### YouTube Music

| | |
| --- | --- |
| Catalogue | YouTube's whole catalogue as the Music app ranks it — the largest set of official uploads available without a licence |
| Access | No key, no quota, no account. `api/ytmusic.ts` asks the search endpoint the YouTube Music web app uses |
| Playback | The whole song in YouTube's official embedded player; no stream is extracted |
| Cost | Free; the player's ads pay the rights holders |
| Licence | YouTube and rights-holder terms; the official player only |
| Status | **Live — provider's player, full length** |

YouTube Music is what the Data API cannot give: a music search that costs no
quota and does not run out at 10,000 units a day. `ytmusicapi` and every other
YouTube Music client speak the same InnerTube endpoint, and Anniefy does the
same from `api/ytmusic.ts`. That endpoint expects a POST and sends no
`Access-Control-Allow-Origin` header, so the browser cannot call it; the
function makes the request and returns only the video id, title, artist, album,
running time and artwork. No key and no account token is involved — only the
public search is used, never playlist creation or anything that would write to
someone's account.

Playback is unchanged from YouTube: the result is a video id, the official
embedded player serves the song, and Anniefy never requests, extracts or
re-hosts audio. A plain `youtube.com` search is tried when the Music answer is
empty, and the Data API source remains the supported path if the undocumented
endpoint changes. On a static host there is no function, so the source reports
`Needs a server proxy` instead of failing every search.
`src/lib/providers/ytmusic.ts`, `api/ytmusic.ts`.

### Audius

| | |
| --- | --- |
| Catalogue | Millions of artist uploads (provider estimate) |
| Access | No key. Public API at `api.audius.co`, CORS enabled |
| Playback | Full-length direct stream with byte-range seeking |
| Cost | Free; artists keep their rights |
| Licence | Each artist's own upload terms |
| Status | **Live — full length verified** |

The existing catalogue: homepage feed, genre rooms, artist pages, albums,
search. Requests carry `app_name=Anniefy` and are cached for five minutes.
`src/lib/audius.ts`.

### Internet Archive

| | |
| --- | --- |
| Catalogue | 77,000+ netlabel items; Live Music Archive, community audio and 78rpm collections on top |
| Access | No key. `advancedsearch.php` + `/metadata/{id}`, CORS enabled |
| Playback | Full-length MP3/OGG with byte ranges |
| Cost | Free; non-profit library |
| Licence | Per item — Creative Commons, public domain or artist-permitted |
| Status | **Live — full length verified** |

What was tested on 5 December 2026:

- `advancedsearch.php` answered `Access-Control-Allow-Origin: *`.
- `/metadata/hw016` listed MP3 derivatives with real running lengths
  (`514.32` seconds) and the item's `licenseurl`.
- `/download/hw016/…mp3` answered a range request with
  `206 Partial Content`, `Content-Type: audio/mpeg`,
  `Content-Range: bytes 0-1023/12345216` and CORS, so seeking works across the
  entire file.

Only `netlabels`, `audio_music`, `etree`, `opensource_audio` and `78rpm` are
searched; podcast and lending-library collections are excluded. Restricted
items (`access-restricted-item`) are dropped rather than half-offered.
`src/lib/providers/archive.ts`.

### Wikimedia Commons

| | |
| --- | --- |
| Catalogue | 100M+ free media files; music, spoken word and historic recordings among them (provider estimate) |
| Access | No key. MediaWiki API with `origin=*`, CORS enabled |
| Playback | Full-length OGG/MP3/Opus/WAV with byte ranges |
| Cost | Free; run by the Wikimedia Foundation |
| Licence | Per file — CC BY, CC BY-SA, CC0 or public domain |
| Status | **Live — full length verified** |

Verified on 5 December 2026: the API returned real durations (205.7 seconds,
345.1 seconds) alongside `LicenseShortName`, the author and the file page. A
range request to `upload.wikimedia.org` answered `206 Partial Content`,
`Content-Type: application/ogg`, `Content-Range: bytes 0-1023/5236138` and
`Access-Control-Allow-Origin: *`. MIDI files are filtered out because browsers
cannot play them. `src/lib/providers/wikimedia.ts`.

### Jamendo (through Openverse)

| | |
| --- | --- |
| Catalogue | 600,000+ tracks (provider estimate) |
| Access | Keyless through the Openverse audio index; Jamendo's own API needs a `client_id` |
| Playback | Full-length MP3 from Jamendo storage |
| Cost | Free catalogue; commercial use of the Jamendo API needs an agreement |
| Licence | Creative Commons, per track; attribution required |
| Status | **Live — full length verified** |

Jamendo's own API is not usable from a browser: it requires a client id and
sends no `Access-Control-Allow-Origin` header (tested), and it has no JSONP
mode. Openverse — the CC search index run by WordPress — indexes Jamendo and
answers with CORS and no key.

Verified on 5 December 2026: a returned Jamendo URL answered a range request
with `206 Partial Content`, `Content-Type: audio/mpeg`,
`Content-Range: bytes 0-2047/1753083`. A 1.75 MB file for a 72-second track is
the whole song, not a clip.

Freesound results are filtered out of Openverse because Openverse indexes
Freesound's *previews*. Any URL containing `/preview` is rejected, and a track
without a known duration is labelled a preview rather than claimed as full.
`src/lib/providers/jamendo.ts`.

Openverse's anonymous quota is small. When it answers `401`, `403` or `429` the
provider rests for 15 minutes instead of retrying on every search, the source
strip reports it as unavailable, and the other catalogues keep working. This is
the one integrated source whose availability depends on a shared anonymous
quota, which is why Wikimedia Commons was added as a dependable third
full-length catalogue.

### Deezer

| | |
| --- | --- |
| Catalogue | 120M+ tracks (provider estimate) |
| Access | No key. Public search API over JSONP |
| Playback | 30 s in Deezer's widget to signed-out visitors, full song once signed in; no third-party stream is exposed |
| Cost | Free search; playback is Deezer's own service |
| Licence | Deezer catalogue licences |
| Status | **Live — provider's player, plus a full-upload match** |

Deezer is the mainstream safety net: songs people search for by name that no
independent artist uploaded. Its API grants metadata, not audio, so a result is
handed to Deezer's own player and clearly labelled. That player plays 30 seconds
to anyone signed out and the whole song once the listener signs in to Deezer
inside it, so the dock says exactly that.

Before a Deezer (or unmatched Spotify) song reaches that player, pressing play
runs a strict lookup for the same recording as a full independent upload across
Audius, the Internet Archive, Wikimedia Commons and Jamendo. A match must share
the title, the artist and a running time within a few seconds, and a
remix/cover/live variant is rejected, so a different recording is never played
in place of the requested one, and an archive.org item without an explicit free
licence is refused (many archive items are unlicensed copies of commercial
releases). Matches play in full inside Anniefy with the
original song's artwork and links; everything else falls back to the platform
player. `src/lib/fullAudio.ts`, `src/lib/usePlay.ts`.

The same lookup runs across a whole album or imported playlist. Pressing play
on an imported playlist matches its opening songs first, starts the set, then
keeps matching in playlist order while it plays, up to 60 lookups per press. A
Deezer release with no open uploads still falls back to Deezer's player; a
Spotify import has no player to fall back to, so a song that never matches is
left out of the set instead of being played by anyone else.

### Audiometa

| | |
| --- | --- |
| Catalogue | 9.6M+ tracks, 850k artists, 1.1M albums (provider figure) |
| Access | Free API key, sent by `api/audiometa.ts`; the browser never sees it |
| Playback | No audio. Each result opens the platform that owns the recording, or a full independent upload when one matches |
| Cost | Free. The catalogue is still seeding, so small independent artists can be missing |
| Licence | Aggregated public metadata; audio rights stay with each platform |
| Status | **Live — metadata, platform's player** |

Audiometa is a *data* catalogue, not a streaming service. A track record carries
BPM, key, ISRC, play counts across Spotify/YouTube/SoundCloud, artwork, release
data and links to the platforms that hold the audio — and no playable file.

That shapes the integration. Search results are mapped onto the app's track
shape, and the Spotify link in the record is what points at the recording: it
becomes a `spotify:` track, and pressing play looks for a full independent
upload of the same song. There is no Spotify player to fall back to, so a
record with no matching upload honestly shows nothing to play. The list endpoint returns no artwork, so the top hits are read in full
once — a row with no cover and nothing to play is worse than no row.

Its key is a secret, so `api/audiometa.ts` holds it: a tiny function that
forwards a track search and single-record lookups, refuses every other path and
parameter, and caches answers at the edge. On a static host there is no
function, so the provider reports `Needs a server proxy` instead of failing
every search. The provider spaces requests 90 ms apart and caches for 5–30
minutes to stay inside 100 requests a minute.

The same catalogue seeded two bundled playlists (see `scripts/`): the car mix,
where each song gets its artwork and Spotify link, and *Tate McRae — everything*,
every one of her 50 recordings it holds. Both are then matched to the official
YouTube upload of each song by `scripts/build-ytmusic-links.mjs` (89/89 and
50/50, by title, artist and running time), so every row plays in full in
YouTube's player instead of sitting there with nothing to play.
`src/lib/providers/audiometa.ts`.

## Investigated, not streaming

### ccMixter

Tens of thousands of CC-licensed remixes. Its query API answers, but with
`Content-Type: text/plain` and **no CORS header, and it has no JSONP mode**
(tested with `f=json`, `f=js`, `f=jsonp` and an `Origin` header). A browser
cannot read the response, and a `<script>` tag cannot capture the value.

Adding it needs a small server proxy. Until then it is not queried, so search
never silently degrades.

### MusicBrainz

30M+ recordings of metadata, CC0, CORS-enabled, no key. It has **no audio**, so
it is not a playback source. It would be useful for release dates, credits and
identifiers, but per-track lookups respect a ~1 request/second limit and would
add seconds to search; it is not wired yet.

### Cover Art Archive

Artwork keyed to MusicBrainz release ids, free and keyless. Artwork only. It
pairs with a future MusicBrainz enrichment step.

### SoundCloud

A huge catalogue, but new API app registration has been closed since 2019, and
only approved partners receive API access. Full playback is not licensed to
third-party apps. The official widget can play public tracks, but search needs
access Anniefy does not have. No audio is scraped or extracted.

### Apple Music

MusicKit JS needs a developer token signed with an Apple private key — a
backend job — plus a paid Apple Developer Program membership and a MusicKit
agreement. Playback requires the listener's Apple Music subscription; everyone
else gets short previews that would have to be labelled. Not integrated because
it cannot be built or tested without a paid account, and because the signing key
must never ship in frontend code.

### Dogmazic

An early French libre-music catalogue with no documented public API and years of
intermittent uptime. Revisit if a stable API appears.

## Architecture

```
src/lib/providers/
  types.ts      ProviderEntry / MusicProvider / ProviderReport
  http.ts       TTL cache, in-flight dedupe, per-host rate limit, timeout, retry
  archive.ts    Internet Archive search, item mapping, release pages
  wikimedia.ts  Wikimedia Commons search and licence mapping
  jamendo.ts    Jamendo through Openverse, preview filtering
  audiometa.ts  Audiometa metadata through the server function
  ytmusic.ts    YouTube Music search through api/ytmusic.ts
  registry.ts   the provider list, unified search, directory, warm-up
src/lib/rank.ts cross-provider dedupe and relevance
src/pages/Sources.tsx the public directory
```

Adding a provider is one object in `registry.ts`:

```ts
{
  id: 'example',
  name: 'Example',
  catalogue: '…',
  access: '…',
  playback: '…',
  cost: '…',
  licence: '…',
  fullLength: 'verified',
  status: () => 'live',
  search: async (query, { limit, signal }) => ({ tracks: [], total: null }),
}
```

`searchEverywhere()` gives each provider its own 11-second budget, records its
result count and latency, and merges everything through `mergeAll()`, which keeps
the full-playable copy of a duplicate. The search page shows a per-source strip;
the player and store need no changes.

Caching and limits:

- responses cached for 5–30 minutes depending on the endpoint;
- simultaneous identical requests share one network call;
- archive.org requests are spaced 120 ms apart, Openverse 400 ms;
- `429`/`5xx` responses retry once, honouring `Retry-After`;
- `warmProviders()` pre-fetches a few archive queries while the app is idle,
  once per browser session.

## Legal notes

- YouTube Music's search is an undocumented endpoint that the provider's own
  web app uses (`api/ytmusic.ts`). Only public search is requested — no OAuth,
  no account writes — and playback stays in YouTube's official player. If it
  stops working, the Data API source still answers.
- No DRM, authentication or geographic restriction is bypassed.
- No audio is copied, re-hosted or proxied; the browser plays the source URL.
- Private keys and access tokens never go into `VITE_*` variables. The one
  `VITE_*` key in this build is YouTube's Data API key, which Google issues for
  browser use: restrict it to the site's address in Google Cloud Console so the
  quota can only be spent from the app itself.
- Attribution and licence text travel with each track and appear in the
  track menu.
- A provider that requires a licence Anniefy does not hold is never streamed by
  Anniefy; its own player serves the song, or the source is not offered.
