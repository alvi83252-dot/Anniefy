# Anniefy — *music, unfenced*

A free-first music streaming app for independent, artist-uploaded music. Discover,
search, build unlimited playlists, save songs and play full tracks without a
subscription.

> **What it is:** a complete, deployed React application with a real HTML5 audio engine,
> a real catalogue and a real import pipeline.
>
> **What it is not:** a Spotify ripper. Spotify's API does not license third-party
> streaming, so Anniefy imports playlist *metadata* and matches each song to a legally
> playable independent upload. Its songs play in Anniefy's own player; Spotify's embed is
> never used. The optional Spotify player is Spotify's own Web Playback SDK on the
> listener's Premium account — nothing is downloaded, proxied or re-hosted.

---

## Live

- App: `https://alvi83252-dot.github.io/Anniefy/` (GitHub Pages)
- Repository: `https://github.com/alvi83252-dot/Anniefy`

The deployed build is the `dist/` output of `npm run build:pages`; see
[Deployment](#deployment).

## Feature set

**Listening**

- Persistent bottom player: artwork, title, artist, play/pause, previous/next, seek,
  volume, shuffle, repeat (off / queue / one), queue management, elapsed and total time.
- One `<audio>` element owned outside React, so playback survives navigation.
- OS media controls and lock-screen metadata via the Media Session API.
- Last queue, position, volume and modes restored on the next visit (paused, as browsers
  require a gesture before audio starts).
- Graceful failure: a dead stream shows a message, skips to the next track and never
  silently pretends to play.
- **Anniefy DJ**: a built-in radio host that picks a set from your playlists and listening
  history, introduces each song out loud with a natural AssemblyAI voice (falling back to
  the device's own engine when no key is set), ducks the music under its voice and tops the
  set up before it runs out. Frequency, voice volume and each kind of announcement are
  settings, and the host can speak in a **voice cloned from a friend's recording** you
  upload — the clips are cut, cleaned and joined on the device, then cloned in your own
  AssemblyAI account once the speaker's permission is recorded, so it needs no server and no
  second account. See [docs/DJ.md](docs/DJ.md).
- **Jam sessions**: start a jam, show the QR code, and let friends queue songs from their
  phones while your device plays them. See [docs/JAM.md](docs/JAM.md).
- Queueing that matches the habit: the **•••** menu offers *Add to queue*, *Play next* and
  every playlist, and on a phone a row swiped to the right joins the queue.
- Playlist links carry the playlist itself, so a shared link opens on a device that never
  had it — no account, no server.

**Catalogue**

- Live Audius catalogue: trending, underground, 11 genres, search across tracks, artists
  and playlists, artist pages with top tracks and releases, album/release pages.
- **Internet Archive, Wikimedia Commons and Jamendo in the same search.** Netlabel
  releases, live concert recordings and public-domain 78s from archive.org; CC and
  public-domain audio from Commons; Creative Commons tracks from Jamendo through the
  keyless Openverse index. All three stream the whole song directly from the source host
  with byte-range seeking, and all three were probed with real range requests. See
  [docs/SOURCES.md](docs/SOURCES.md) and the in-app **Music sources** page.
- **Audiometa in the same search**, for BPM, key, ISRC, play counts and artwork across
  ~9.6M tracks. It is a metadata catalogue with no audio, so each result plays in the
  platform that owns the recording, after the usual lookup for a full upload. Its key is
  server-side (`api/audiometa.ts`), so the browser never sees it.
- **The car mix, as the main playlist.** `src/data/main-mix.json` carries the listener's
  Spotify playlist — 88 songs after one duplicate recording was collapsed; *Tate McRae —
  everything* (`src/data/tate-mcrae.json`) carries all 49 distinct recordings Audiometa holds
  for her. Both are rebuilt with `npm run seed:main-mix` and `npm run seed:artist`, then
  `npm run seed:links` matches every song to its official YouTube upload (89/89 and 50/50, by
  title, artist and running time), so each one plays in full in YouTube's official player.
- **Global search across Deezer too**, so songs people look for by name are found even when
  no independent artist uploaded them. Deezer needs no key or account. Pressing play first
  looks for the same recording as a full independent upload and plays it here in full when one
  exists; otherwise the song opens in Deezer's own player (the dock above the mini player),
  which gives 30 seconds to signed-out visitors and the whole song after signing in there. The same
  lookup fills a whole Deezer album or imported playlist while it plays, appending each full upload
  it finds in track order. Deezer
  results can be liked and saved to playlists like any track. Results from both catalogues are
  merged, de-duplicated and ranked by title/artist match plus Deezer's popularity score, with
  the original recording ahead of remixes and sped-up uploads.
- **YouTube in the same search, with whole playlists.** Official uploads of mainstream
  releases, played in full by YouTube's own embedded player — the rights holder's video, its
  ads, no extracted stream. Paste any public playlist link on the import page and every page of
  it is read, so a 500-song playlist arrives complete; `Play all` hands the whole thing to
  YouTube's playlist player, in order. Needs a YouTube Data API key in `VITE_YOUTUBE_API_KEY`;
  searches are cached and budgeted because the API charges 100 of its 10,000 daily units each.
- **YouTube Music in the same search, with no key.** The Music catalogue ranks YouTube's
  official uploads by song rather than by video, and its search needs no API key and no
  quota: `api/ytmusic.ts` asks the same endpoint the Music web app uses, so mainstream songs
  are found even when no Data API key is set. Every result plays in full in YouTube's own
  player, and the Data API source stays as the supported fallback.
- **Songs you save play with no connection.** Any recording Anniefy streams itself can be
  downloaded from its ⋯ menu and then plays offline — the browser keeps the file in
  IndexedDB, Android keeps it in app-private storage so Media3 still drives the
  notification and lock-screen controls. Songs that belong to YouTube's or Deezer's own
  catalogue are never copied or extracted: they stay in the player that holds the licence.
- Bundled snapshot (`src/data/catalog.json`, 320 tracks / 28 artists / 8 playlists) so the
  home feed is instant and still works if the API is unreachable.
- Your imported Spotify playlist **Cafe** (`src/data/cafe.json`, 98 tracks). 34 are
  matched to independent uploads and stream in full; the rest are matched again whenever a
  set starts and are never swapped for a different recording. No Spotify player is embedded.

**Library**

- Sign up, sign in, sign out, profile name/email/avatar, change password, delete account.
- Unlimited playlists: create, rename, delete, add/remove songs, reorder, cover, public or
  private, shareable links.
- Liked Songs, Recently Played with timestamps and clearing, followed artists.
- Guest mode with automatic merge into the first account created on the device.
- Lightweight on-device recommendations from likes, plays, genres and artists — no paid AI
  service.

**Discovery and search**

- Search with debounce, categories (songs/artists/playlists), recent searches and
  partial-name matching.
- Genre rooms with mood filters, curated shelves and editorial playlists.

**Admin**

- Review artist submissions (approve/reject with a review note).
- Publish licensed tracks with audio/artwork URLs, genre and licence record.
- Edit metadata, remove tracks, licensing table, pending/published counters.

**Craft**

- Dark, original design system: charcoal surfaces, violet → pink → mint gradients,
  glassy header and player, rounded cards, animated transitions, no Spotify branding.
- Responsive from 320 px phones to wide desktops; the right rail appears from `xl`.
- Accessible labels, keyboard-focus rings, `aria-pressed` states, reduced horizontal
  overflow on mobile.

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, TypeScript, Vite 8, Tailwind CSS 4 |
| Icons / state | Lucide, Zustand |
| Audio | HTML5 `Audio` + Media Session API (singleton engine) |
| Catalogue | Audius, Internet Archive, Wikimedia Commons, Jamendo/Openverse, Deezer (keyless), YouTube (Data API key), YouTube Music (keyless) |
| Accounts | Supabase Auth (session kept on the device), with everything else mirrored to one `user_state` row; local-first PBKDF2 accounts when no keys are set |
| Import | Spotify Web API (metadata only, PKCE or pasted token); YouTube playlists (Data API v3) |
| Hosting | GitHub Pages (static, free) |
| PWA | Web app manifest + shell-only service worker (`public/sw.js`) |
| Android | Capacitor 8, Media3/ExoPlayer `MediaSessionService`, Play Store AAB |

## Project layout

```
src/
  components/     layout, player, queue, shelves, rows, genre tiles, UI primitives
  lib/
    audio.ts      singleton playback engine (queue, shuffle, repeat, persistence)
    audius.ts     cached, timeout-guarded API client + normalisers
    catalog.ts    live catalogue with bundled fallbacks, genres and moods
    providers/    provider registry, Internet Archive, Wikimedia Commons, Jamendo, HTTP cache
    rank.ts       cross-provider dedupe and relevance scoring
    spotify.ts    playlist import, PKCE flow, matching orchestration
    match.ts      conservative title + artist matcher
    recommend.ts  on-device taste profile and shelves
    db.ts         defensive localStorage persistence
    auth.ts       PBKDF2 hashing and validation
    cloud.ts      Supabase accounts, session persistence and library sync
    system.ts     curated/imported playlists and lookups
  pages/          Home, Discover, Search, Library, Liked, RecentlyPlayed, Collections,
                  Playlist, Album, Artist, Sources, Settings, Auth, Import, Admin,
                  Submit, Misc
  store/          app store (accounts, libraries, admin) + player binding
  data/           bundled catalogue and the imported Cafe playlist
  types.ts        shared domain types
public/           manifest, service worker, offline page, icons, privacy policy
android/          Capacitor Android project (Java + Media3 playback service)
resources/        icon/splash sources for @capacitor/assets
play-assets/      store icon, feature graphic and phone screenshots
scripts/          catalogue + playlist builders, brand assets, screenshots, builds
docs/             Android, Play Store, privacy, Spotify import and Supabase guides
supabase/         optional cloud schema and RLS migration
tests/            matcher, recommender and persistence tests
```

### How playback stays alive

`src/lib/audio.ts` owns the only `Audio` element in the app, outside the React tree.
React subscribes through `src/store/player.ts`, so route changes never touch the audio
node. Queue order is the playback order; toggling shuffle rebuilds it around the current
track, and turning shuffle off restores the original order at the same track.

On Android the same engine delegates to the native Media3 service instead: the queue is
handed to ExoPlayer, which keeps the MediaSession (notification + lock screen), audio
focus and noisy-headphone handling. The player holds a wake lock, so a song keeps playing
after the phone is locked. The WebView only mirrors the state it reports.

A song YouTube owns plays in YouTube's own **IFrame Player API** frame
(`src/lib/youtubeIframe.ts`, `src/components/youtubePlayer.tsx`). The dock is mounted
in the app shell, so navigating between pages never recreates the player; play/pause,
previous, next, mute and volume drive YouTube's documented player methods. When the
browser refuses autoplay the dock offers an explicit **Tap to play** instead of
starting muted, and a video whose rights holder disabled embedding says so and links
to YouTube. The audio itself stays inside YouTube's frame — nothing is extracted,
recorded or re-hosted.

A downloaded song plays from its saved copy — a `blob:` URL in the browser, a `file://`
URL on Android — so the engine, the Media Session and the lock screen behave the same
with the network off. `src/lib/offline.ts` owns the library; `src/store/offline.ts` is
what Settings and the track menu read. Songs Anniefy may not stream itself are never
offered for download, because their audio is not Anniefy's to copy.

## Installable PWA

The site ships a web app manifest, maskable icons, an install prompt and a service
worker that caches **the app shell only**. Audio streams, cross-origin requests,
authenticated responses and anything with a `Range` header are never cached, so
protected music and user data stay out of the browser cache. Navigations are
network-first, with the cached shell and then `offline.html` as fallbacks.

- Manifest: `public/manifest.json`
- Service worker: `public/sw.js` (registered only in production builds, never inside
the Android app)
- Install UI: banner (`src/components/installPrompt.tsx`) and Settings → Install the app
- Offline page: `public/offline.html`
- Icons/splash: `npm run assets`

Install from Chrome/Edge with the address-bar install button, or Safari → Share →
Add to Home Screen.

## Android app

One codebase: `npm run android:sync` builds the site and packages it into the native
shell. See **[docs/ANDROID.md](docs/ANDROID.md)** for the architecture, JDK/SDK
requirements, signing and the device test checklist, and
**[docs/PLAY_STORE.md](docs/PLAY_STORE.md)** for the listing copy, data-safety answers
and submission steps.

```bash
npm run android:debug    # debug APK
npm run android:apk      # signed release APK (direct install)
npm run android:aab      # Play Store bundle
```

Prebuilt, signed artifacts live in [`release/`](release/README.md):
`anniefy-1.0.5.apk` for direct installation and `anniefy-1.0.5.aab` for Play.
The app is not published on Google Play.

Every push to `main` publishes both halves of the app through
[`.github/workflows/publish.yml`](.github/workflows/publish.yml): the website and
a freshly signed APK, plus `version.json` and the APK beside the site. The version
code is the commit count, so a new build always installs over the old one, and an
installed phone notices it after launch and offers the update (Settings →
**App updates**). APK steps need the four `ANDROID_*` signing secrets listed in
[`release/README.md`](release/README.md); without them only the website deploys.

Release signing reads `android/keystore.properties`, which is git-ignored along with
the keystore itself. Nothing is published to Google Play: that requires the developer
account, testing and Google's review. The privacy policy is served at
`/privacy.html` and also exists as [docs/PRIVACY.md](docs/PRIVACY.md).

## Local development

Requires Node 20+ (developed on Node 24).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # matcher, recommender, persistence
npm run build      # type-check + production build
npm run preview    # serve dist/
npm run assets     # regenerate PWA icons, splash and Play artwork
```

Optional refreshes of the bundled catalogue (network access required):

```bash
npm run seed:catalog   # rebuild src/data/catalog.json from Audius
npm run seed:cafe      # re-import + match the Spotify "Cafe" playlist
```

### End-to-end checks

The smoke test drives real Chromium against a build and verifies playback,
navigation persistence, pause, likes across a reload, signup, playlist creation,
admin access, mobile layout and a shared deep link:

```bash
npx playwright install chromium   # once
npm run preview                   # http://localhost:4173 in another terminal
npm run smoke

# or against the deployed site
BASE_URL=https://alvi83252-dot.github.io/Anniefy/ npm run smoke
```

Last verified against production: 19/19 checks passed, including real audio
progress (`206`/`302` media responses) and the 98-track Cafe playlist.

## Deployment

### GitHub Pages (used for this build)

```bash
npm run build:pages               # base /Anniefy/, writes dist/404.html + .nojekyll
```

Then publish `dist/` to the `gh-pages` branch and select it in **Settings → Pages**:

```bash
npx gh-pages -d dist -b gh-pages
```

`404.html` forwards deep links (`/playlist/...`, `/artist/...`) back into the SPA, so
refreshing a nested route works on a static host. Set `VITE_BASE` if the repository is
renamed or served from a custom domain:

```bash
VITE_BASE=/ npm run build:pages
```

### Automatic publishes

`.github/workflows/publish.yml` runs on every push to `main` (and on demand) and
rebuilds everything from that commit: `npx tsc --noEmit`, the unit tests, the
site for Pages, then the signed APK and AAB, then `version.json` and the APK
next to the site, and finally a `latest` GitHub release carrying both binaries.
Nothing has to be deployed by hand.

| Secret | Purpose |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 android/keystore/anniefy-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | store password |
| `ANDROID_KEY_ALIAS` | key alias (`anniefy`) |
| `ANDROID_KEY_PASSWORD` | key password |
| `VITE_SUPABASE_URL` | the same value as `.env.local` — without it the pipeline leaves the live site alone |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (public, RLS-protected) |
| `VITE_YOUTUBE_API_KEY` | optional — YouTube search and playlist import |
| `VITE_ADMIN_EMAILS` | optional — admin addresses |
| `VITE_JAM_RELAY_URL` | optional — a fixed jam-session broker |
| `VITE_SPOTIFY_CLIENT_ID` | optional — the bundled public client id is the default |

Everything in the table except the signing material is public: it is bundled into
the site and the APK. Copy the values from `.env.local`. Until
`VITE_SUPABASE_URL` is set the pipeline deliberately skips the site deploy, so CI
cannot quietly replace the working site with a local-first build — the APK and
its `version.json` still publish.

### Vercel / Cloudflare Pages / Netlify

`vercel.json` is checked in, so Vercel needs no dashboard configuration: it installs
dev dependencies explicitly (`npm ci --include=dev`), runs `npm run build` (the
`tsc --noEmit` type check, then Vite), serves `dist`, and rewrites `/*` to
`/index.html`. On other hosts use the same build command, output directory and
rewrite; `npm run build:web` is a Vite-only build for cases where type checking
happens somewhere else.

Keep TypeScript on the 5.x line. TypeScript 7 ships the native compiler, and
`@vercel/node` writes its type-checking tsconfig into a temporary directory, where
`node_modules/@types` is out of scope — every function in `api/` then fails with
`TS2688: Cannot find type definition file for 'node'` even though `tsc --noEmit`
passes locally. `typescript: "^5.9.3"` avoids that path entirely.

Any `VITE_*` value you want on the deployed site (the YouTube key, the Spotify client
id) has to be added in the host's environment settings — `.env` files are not
committed, so a Vercel build ships without them.

## Environment variables

Everything is optional; the app works with none of them. Copy `.env.example` to
`.env.local` (never commit it).

| Variable | Purpose |
| --- | --- |
| `VITE_BASE` | Build base path (`/Anniefy/` for a project site) |
| `VITE_SPOTIFY_CLIENT_ID` | Enables one-tap Spotify sign-in (PKCE, no secret) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Accounts and library sync. Both are public keys — Row Level Security protects the rows |
| `VITE_ADMIN_EMAILS` | Comma-separated emails that get the administrator role in cloud mode |
| `AUDIOMETA_API_KEY` | Server-side only (`api/audiometa.ts`): the Audiometa metadata search. Never give it a `VITE_` prefix |
| `VITE_AUDIOMETA_PROXY_URL` | Where the Audiometa function lives, if not `/api/audiometa` |
| `ASSEMBLYAI_API_KEY` | Server-side only (`api/voice.ts`): voices the DJ for every visitor. A visitor's own key, pasted in Settings → DJ voice, is what clones and speaks a friend's voice from the browser |
| `ELEVENLABS_API_KEY` | Optional, server-side only (`api/clone.ts`, `api/voice.ts`): lets the app make a voice clone itself instead of using AssemblyAI's catalog. Instant Voice Cloning needs a Starter plan or above |
| `VITE_VOICE_PROXY_URL` | Where the voice function lives, if not `/api/voice` |
| `VITE_CLONE_PROXY_URL` | Where the clone function lives, if not `/api/clone` |

Never put a client secret, service-role key or access token in a `VITE_` variable:
those values are bundled into public JavaScript. Access tokens belong in session storage,
which is where the Spotify import keeps them.

## Accounts and data

- Accounts live in Supabase Auth when `VITE_SUPABASE_URL` and a publishable key are set;
  the session is kept on the device, so closing the app and coming back keeps you signed in.
  Signing up opens the session straight away — there is no confirmation email once
  **Confirm email** is off in the Supabase auth settings, and no `profiles` table to create.
- One `user_state` row per account mirrors likes, playlists, follows, history, recent searches,
  the admin catalogue and artist submissions, and is pulled back on launch and on sign-in
  (merged, never overwritten).
- Administrators are the addresses listed in `VITE_ADMIN_EMAILS`. Passwords never reach the app.
- Without those keys the app stays local-first: PBKDF2-SHA256 accounts (150k iterations)
  and everything in `localStorage`, exactly as before.
- Libraries also stay in `localStorage`, so the app works offline; the Spotify token lives
  in `sessionStorage` only.
- Setup, SQL and policies: [docs/SUPABASE.md](docs/SUPABASE.md).

## Spotify import

See [docs/SPOTIFY.md](docs/SPOTIFY.md). Short version:

1. **Shared link, no token:** paste a playlist link and press *Add playlist*. The playlist
   is saved with its public name and cover — no sign-in, no token, no new tab.
2. **Advanced:** paste an access token with `playlist-read-private`, or connect with PKCE
   when `VITE_SPOTIFY_CLIENT_ID` and a matching redirect URI are configured. All tracks
   (every song, up to Spotify's 10,000-item limit) are read and matched to playable independent uploads with a conservative
   title + artist matcher.
  3. Matched tracks play in full in Anniefy's own player; the rest are matched as the set
   runs, and a song with no open upload of the same recording plays in the official player
   that holds it (YouTube's own upload, or the opt-in Spotify player) instead of being
   dropped. Spotify's embed is never used — it stops at 30 seconds for a signed-out listener.
3. **Spotify player (optional):** Settings → *Spotify player* plays a song through
   Spotify's Web Playback SDK, on the listener's own Premium account: full length, no ads,
   no skip limit. A free account is refused by Spotify and the song goes to the platform
   player that holds the licence. See [docs/SPOTIFY.md](docs/SPOTIFY.md#the-spotify-player-opt-in-premium).


## Music sources, licensing and credits

Every source's catalogue, access requirement, playback permission and cost is documented
in **[docs/SOURCES.md](docs/SOURCES.md)** and shown in the app at `/sources`.

- **Audius** (<https://audius.co>) — full tracks uploaded and licensed by each artist.
  Every row links to the original upload; attribution is shown.
- **Internet Archive** (<https://archive.org>) — open-licence netlabel releases, Live Music
  Archive concert recordings and public-domain 78s. Full-length MP3/OGG streamed from
  archive.org with byte ranges; restricted lending items are excluded.
- **Wikimedia Commons** (<https://commons.wikimedia.org>) — CC BY, CC BY-SA, CC0 and
  public-domain audio with real durations and per-file licences. Full-length OGG/MP3
  streamed from `upload.wikimedia.org`; MIDI and unplayable containers are filtered out.
- **Jamendo** (<https://www.jamendo.com>) — Creative Commons tracks, reached through the
  keyless Openverse audio index because Jamendo's own API is not browser-reachable. Full
  MP3s stream from Jamendo storage; preview-only sources are filtered out. Openverse's
  anonymous quota is small, so this source rests for 15 minutes if it rate-limits.
- **Deezer** (<https://deezer.com>) — mainstream releases, matched first to a full independent
  upload so they can play here in full, and otherwise played by Deezer's own licensed player
  (30 seconds signed out, full once signed in). Anniefy never touches that audio.
- **YouTube** (<https://www.youtube.com>) — official uploads and public playlists, played in
  full by YouTube's own embedded player. The Data API supplies titles, artwork and running
  times; Anniefy never downloads or re-hosts that audio. The API key lives in
  `VITE_YOUTUBE_API_KEY` and should be restricted to the site's address.
- **YouTube Music** (<https://music.youtube.com>) — the Music app's ranking of the whole
  YouTube catalogue, searched through `api/ytmusic.ts` with no key and no quota, and played
  in full by YouTube's embedded player. It is an undocumented endpoint, so the Data API
  source remains the supported fallback.
- **Spotify** (<https://spotify.com>) — playlist metadata only, with the listener's
  authorisation; its songs are matched to open uploads and played by Anniefy itself.
- **Artist submissions** — reviewed by an administrator with a licence record before
  publishing; admins link to audio hosted elsewhere rather than re-hosting it.

ccMixter, MusicBrainz, Cover Art Archive, SoundCloud, Apple Music and Dogmazic were
investigated and are listed on the sources page with the exact reason each cannot stream
here today (missing CORS, no API access, or a licence Anniefy does not hold).

No DRM, authentication or geographic restriction is bypassed, and no audio is downloaded,
proxied, cached or re-hosted. Anniefy is an independent project, not affiliated with or
endorsed by any provider or rights holder. All music rights remain with the artists. If
you are a rights holder and want something removed, use the submission page to get in
touch.

## Known limitations

- The DJ only queues songs Anniefy can stream itself. An imported playlist is matched to
  open uploads when its set starts; a track with no open upload is played by the platform
  that holds it, and only a track no player can reach is left out.

- Spotify audio cannot be streamed by third-party apps, so Anniefy never touches it and
  never embeds Spotify's player — that player stops at 30 seconds for a signed-out listener
  and interrupts a set with ads. In the bundled Cafe import, 34 of 98 tracks match an
  independent upload and stream in full; the rest are offered to the lookup again on the
  next play.
- The bundled catalogue is a snapshot; live results need network access.
- Audiometa carries no audio: its results play in the platform that owns the song, so it
  widens search and metadata rather than adding a stream of its own. Its catalogue is still
  seeding, so an independent artist can be missing.
- ccMixter needs a server proxy (its API sends no CORS header and has no JSONP); it is not
  queried rather than failing silently. Apple Music, SoundCloud and Dogmazic are likewise
  listed but not streamable in this build.
- Jamendo search depends on the Openverse index, which is anonymous and rate-limited; the
  app caches responses, spaces requests and rests the source after a 401/429, but heavy
  use may still leave it unavailable for a while.
- With no Supabase keys, accounts are per-browser: clearing site data removes them (export first from Settings).
- Admin uploads use direct audio URLs — no file storage bucket is wired in this build.
- The admin catalogue and artist submissions stay on the device that reviewed them; only
  the listener's own library is synced.
- Track durations for admin-published URLs are read from the file at playback time.

## Roadmap

- Sync the admin catalogue and artist submissions through Supabase too.
- Add a small optional proxy so ccMixter and other CORS-blocked catalogues can join search.
- Add queue reordering by drag, and playlist collaborative editing.
- Ship an iOS build from the same Capacitor project (no iOS target exists yet).
- Cache artwork for offline browsing without touching audio or user data.
