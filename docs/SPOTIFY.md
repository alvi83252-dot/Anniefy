# Spotify playlist import

Anniefy can bring a Spotify playlist into your library. This is an **import**, not a
streaming bridge: Spotify's Web API does not license third-party apps to stream its
catalogue. So Anniefy imports metadata and matches each song to a playable,
artist-uploaded version on Audius. Songs with no full upload play in full through
Spotify's official embed player, and imported playlist pages embed the whole playlist —
nothing is left locked.

```
Spotify playlist ──▶ titles, artists, artwork, links
                              │
                     match (title + artist)
                              ▼
        playable independent upload ──▶ in-app full playback
        no independent upload        ──▶ Spotify embed player
```

The matcher lives in `src/lib/match.ts`. It requires **both** a strong title overlap and
the artist name to appear, so it never silently substitutes a different song. When a match
is found the Spotify link is kept on the track for attribution and one-tap access to the
original.

## The easiest path — paste a shared link (no token)

Open **Import**, paste any public playlist link and press **Add playlist**. Nothing is
signed in: Anniefy reads only the playlist's public name and cover from Spotify's
CORS-enabled oEmbed endpoint, saves it to your library, and the playlist page plays the
whole thing through Spotify's official player. Every song is audible inside Anniefy and
no new tab opens.

A link alone cannot read the track list — Spotify's Web API requires a token for that, and
its embed HTML is not readable cross-origin. That is what the advanced option below is for:
with a token each song is matched to an independent upload and streams in full from
Anniefy itself.

```
shared link ──▶ oEmbed (name + cover only)
                      │
                      ▼
        playlist page ──▶ Spotify's official player, in-app
```

## Option A — paste an access token (works immediately)

1. Sign in at <https://developer.spotify.com/dashboard> and open your app.
2. For a quick test you can use the **Web API console** or Spotify's
   [authorization guide](https://developer.spotify.com/documentation/web-api/concepts/authorization)
   to obtain a user access token with these scopes:
   - `playlist-read-private` — your private playlists
   - `playlist-read-collaborative` — shared playlists
3. Open **Anniefy → Import**, paste the token, keep the playlist link and press
   **Import playlist**.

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

## Limits and behaviour

- The whole playlist is read — every song up to Spotify's 10,000-item limit, 100 per
  request. Paging is driven by the playlist's own `total` and by the length of each answer,
  never by `next`, because Spotify has answered a complete playlist in one page with
  `next: null`; offsets advance by what arrived, so a short page cannot skip songs. Both
  the 2026 `/items` endpoint (with its `item` field) and the older `/tracks` one are read.
- The import reports what Spotify says the playlist holds, so a short read is shown instead
  of passing silently.
- Matching runs four lookups at a time with progress shown in the UI.
- Re-importing the same playlist replaces the previous copy (the playlist id is stable).
- A failed match is **not** an error: the track keeps its Spotify link and a "Spotify"
  badge, and pressing it opens Spotify's official embed player inside Anniefy instead of
  pretending to stream.
- Private playlists require the token to belong to an account that can read them.

## What Anniefy will not do

- Download, proxy, cache or re-host Spotify audio.
- Scrape Spotify, YouTube or any other platform to bypass restrictions.
- Offer a track as playable when the audio is not licensed for it.

The bundled **Cafe** playlist (`src/data/cafe.json`, built with
`npm run seed:cafe`) is an example of the import output: 98 tracks imported with the
listener's permission, 34 of them matched to independent uploads that stream in full. The
other 64 play in full in-app through Spotify's official player, so every song is audible.

## Rebuilding the bundled import

```bash
SPOTIFY_TOKEN=... node scripts/fetch-spotify-playlist.mjs   # export all tracks to JSON
npm run seed:cafe                                          # match to playable uploads
```

`scripts/seed/` is git-ignored because it contains a personal listening export; only the
curated, matched result in `src/data/cafe.json` is committed.
