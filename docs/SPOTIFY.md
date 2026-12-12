# Spotify playlist import

Anniefy can bring a Spotify playlist into your library. This is an **import**, not a
streaming bridge: Spotify's Web API does not license third-party apps to stream its
catalogue. So Anniefy imports the metadata and matches each song to its **own YouTube
upload**, which plays in full inside YouTube's official IFrame Player API, in the app's
player dock. There is no Spotify player inside the app, so nothing stops at a 30-second
preview.

```
Spotify playlist ──▶ titles, artists, artwork, links (order kept)
                              │
          match: title + artist + running time, no remix/live/cover
                              ▼
        matched YouTube upload ──▶ YouTube IFrame Player API, full song
        no safe match          ──▶ kept, marked "No YouTube match", never swapped
```

The matcher lives in `src/lib/youtubeMatch.ts`. It requires a strong title overlap, the
artist name in the upload's credit **and** a running time that agrees, and it refuses a
remix, live take, cover or sped-up edit unless the song asked for is that version. A wrong
match is fixed from the track's **···** menu → **Change YouTube match**, which searches
YouTube again and lists the real titles for the listener to choose. When a match is found
the Spotify link is kept on the track for attribution and one-tap access to the original.

Searching uses `api/ytmusic.ts` first (no key, no quota). Its answer is final: an honest
empty list never spends 100 units of the YouTube Data API v3 quota on the same words. The
Data API (with `VITE_YOUTUBE_API_KEY`) is the fallback when the Music function is not
deployed, and then only one wording is tried. When neither answers, the song is marked
unmatched with the reason — the import never invents a success.

An answer is remembered for half an hour in memory and, for a hit, on the device, so
re-importing the same playlist or starting a second set costs no lookup at all.

## The easiest path — paste a shared link (no token)

Open **Import**, paste any public playlist link and press **Import playlist**. No sign-in is
needed: Spotify's public embed view of a playlist carries its whole track list, the function
in `api/spotify.ts` reads that view for the browser (the page itself has no CORS header and
cannot be read from a page), and each song is matched to its own YouTube upload.

```
shared link ──▶ /api/spotify?id=… ──▶ titles, artists, running times, order
                                             │
                     match by title + artist + running time
                                             ▼
                       /playlist/spotify~… plays in full in YouTube’s player
```

- The function returns metadata only: id, title, artist, running time and whether Spotify
  says the song is playable. It never requests or passes on audio.
- Spotify's public view stops at its **first 100 songs**. The import says so, and the
  advanced option below reads the rest with a token. Playlists of 100 or fewer import in
  full.
- On a host with no function (a static GitHub Pages deploy), the request comes back as the
  app's HTML. The app then adds the link's public name and cover through Spotify's
  CORS-enabled oEmbed endpoint, says why it stopped there, and never reports a false import.
- A private playlist has no public view. It needs the token below; the import says that in
  a sentence instead of adding an empty playlist.

## Option A — paste an access token (works immediately)

1. Sign in at <https://developer.spotify.com/dashboard> and open your app.
2. For a quick test you can use the **Web API console** or Spotify's
   [authorization guide](https://developer.spotify.com/documentation/web-api/concepts/authorization)
   to obtain a user access token with these scopes:
   - `playlist-read-private` — your private playlists
   - `playlist-read-collaborative` — shared playlists
3. Open **Anniefy → Import → Advanced**, paste the token, keep the playlist link and press
   **Import with matching**. Use it for a private playlist, or for a public one longer than
   100 songs.

Access tokens expire after about an hour. Anniefy stores the token in
`sessionStorage` for the current tab only; it is never written to disk, never committed
and never sent anywhere except `api.spotify.com`.

CORS: Spotify's Web API allows browser requests with a bearer token, and the PKCE token
exchange is CORS-enabled, so no backend proxy is required.

## Option B — one-tap "Connect with Spotify" (PKCE)

PKCE keeps the client secret out of the browser, which is exactly what a static host needs.

1. In the Spotify developer dashboard create an app.
2. Add **Redirect URIs** — they must match the deployed URL exactly:

   ```
   http://localhost:5173/callback
   https://<your-user>.github.io/Anniefy/callback
   ```

   Trailing slashes matter; `/callback` is the route Anniefy serves.
3. Set the client id when building or developing:

   ```bash
   # .env.local (never commit it)
   VITE_SPOTIFY_CLIENT_ID=your_client_id
   ```

   Only the **client id** is needed. Never put a client secret in a `VITE_` variable:
   everything prefixed with `VITE_` is bundled into the public JavaScript.
4. Open **Import → Connect with Spotify**. Anniefy generates a verifier, challenges it
   with SHA-256, completes the authorisation-code exchange and keeps the token in
   `sessionStorage`.
5. If the redirect URI does not match, Spotify returns `INVALID_CLIENT: Invalid redirect URI`.

The flow is implemented in `src/lib/spotify.ts` (`beginSpotifyLogin` /
`completeSpotifyLogin`) and the callback route is `src/pages/Misc.tsx`.

## The Spotify player (opt-in, Premium)

Settings → **Spotify player** plays songs with Spotify's own Web Playback SDK, driven by the
listener's Spotify account. It is the one honest way to hear Spotify's catalogue here:
Spotify streams its own audio to the account that pays for it, so nothing is downloaded,
proxied or re-hosted by Anniefy.

- **Premium** gets full-length songs, no ads and no skip limit — that is the subscription
doing it, not an app-side trick. The app's queue drives play/pause/skip, so a skip costs
nothing.
- **Free** accounts are refused by Spotify (`account_error`). Anniefy shows that sentence and
  hands the song to the platform player that holds the licence; it never dresses up an ad or
  a 30-second preview as a song.
- The device is named **Anniefy**, so it appears that way in Spotify's own device picker.
  Turning the option off disconnects it.
- The player needs the `streaming` scope (plus `user-modify-playback-state`). The PKCE flow
  requests them; pasted tokens need them too.
- The access token lasts about an hour; a PKCE **refresh token** is used to renew it without
  asking again. Both stay in `sessionStorage` for the tab, like the import token.
- Renewal follows Spotify's documented lifecycle: a `401` renews the token once and retries
  the request once, the token is renewed shortly before it expires, a renewal already under
  way is shared by every caller (Spotify rotates the refresh token on use), and only a dead
  refresh token asks the listener to connect again. A `429`/`5xx` from the token endpoint
  keeps the sign-in for a later attempt instead of discarding it.
- A song only qualifies when it names its Spotify recording — an imported (or matched) song
  keeps its `open.spotify.com/track/…` link, which is the id that is played.
- A hand-off sends the run that follows rather than a single track, capped at
  `SPOTIFY_RUN_LIMIT` (20) songs. The run ends at the first song Anniefy can stream itself,
  or at the first one with no Spotify recording, so the set's order never changes.

In the Android build the PKCE redirect is `https://localhost/callback`, which Spotify will not
accept as a registered redirect URI, so connect there with a pasted token that carries the
`streaming` scope (the token lives in the WebView's session). The web build is the place for
the one-tap flow.

Phone-locked playback: songs Anniefy streams or has downloaded are served by its native
Media3 service, which keeps running with the screen off (see `docs/ANDROID.md`).

The Spotify player streams inside the app's WebView, so it can never be offline — nothing is
downloaded — and whether a *single* stream survives a lock is up to the device. What it does
do is keep the set moving: a hand-off queues the song **and the Spotify-only songs after it**
in one call (`spotifyRunUris` in `src/lib/spotifyPlayer.ts`), so Spotify's own player advances
through them with no JavaScript in between. That is what stops a set dying after one song
when Android throttles the backgrounded WebView. A run still needs a connection and a Premium
account, and swiping the app away ends it; for a set that must play with no signal at all,
download the songs Anniefy streams itself.

## Playing an import

Pressing play on an imported playlist plays it inside Anniefy, in its own order:

1. The opening songs are matched first, four at a time, so playback starts in a few seconds
   rather than after a hundred lookups.
2. The rest are matched while the set plays and join the queue in playlist order.
3. A song with no open upload of the same recording keeps its place and is played by the
   platform that holds it: YouTube's official player for its own upload, or Spotify once the
   listener has switched on the optional Spotify player. Spotify's embed is still never
   used — it stops at 30 seconds for a signed-out listener — and only a song with no player
   at all is left out of the set.
4. The whole set, matches saved in, is written back into the playlist, so the next press is
   instant and no song is dropped from it.

The DJ offers the same playlist as a set and asks first: **Play it in order**, or **Mix it
with my taste**, which weaves in what the listener already likes and plays.

## Limits and behaviour

- With a token the whole playlist is read — every song up to Spotify's 10,000-item limit,
  100 per request. Paging is driven by the playlist's own `total` and by the length of each
  answer, never by `next`, because Spotify has answered a complete playlist in one page with
  `next: null`; offsets advance by what arrived, so a short page cannot skip songs. Both the
  2026 `/items` endpoint (with its `item` field) and the older `/tracks` one are read.
- A shared link reads Spotify's public view, which holds the first 100 songs. The import
  reports that limit instead of passing silently.
- The import reports what Spotify says the playlist holds, so a short read is shown instead
  of passing silently.
- Matching runs three lookups at a time with progress shown in the UI.
- Re-importing the same playlist replaces the previous copy (the playlist id is stable).
- A failed match is **not** an error and never a substitute: the song keeps its Spotify link
  for attribution and is never swapped for a different recording. It plays in the official
  player that legitimately holds it (YouTube's own upload, or the opt-in Spotify player)
  when one exists, and is only left out of the set when none does.
- Private playlists require the token to belong to an account that can read them.

## What Anniefy will not do

- Download, proxy, cache or re-host Spotify audio.
- Scrape Spotify, YouTube or any other platform to bypass restrictions.
- Offer a track as playable when the audio is not licensed for it.

The bundled **Cafe** playlist (`src/data/cafe.json`, built with
`npm run seed:cafe`) is an example of the import output. Re-measured against the free
YouTube Music search: **72 of its 98 songs** match an upload of the same recording. The
other 26 stay unmatched, and most of them are remixes, covers, bootlegs and 8D or slowed
edits — different recordings that have no upload of their own, so the original is never
played in their place. Each of those rows keeps its place, says “No YouTube match”, and can
be matched by hand from its **···** menu.

## Rebuilding the bundled import

```bash
SPOTIFY_TOKEN=... node scripts/fetch-spotify-playlist.mjs   # export all tracks to JSON
npm run seed:cafe                                          # match to playable uploads
```

`scripts/seed/` is git-ignored because it contains a personal listening export; only the
curated, matched result in `src/data/cafe.json` is committed.
