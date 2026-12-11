# Installable Anniefy builds

| File | Purpose |
| --- | --- |
| `anniefy-1.0.7.apk` | Signed release APK — install directly on an Android phone |
| `anniefy-1.0.7.aab` | Android App Bundle — upload to Google Play |

- Package: `com.anniefy.music` · versionCode `50` · versionName `1.0.7`
- minSdk 24 (Android 7.0) · targetSdk 36
- Signed with the local upload key in `android/keystore/anniefy-release.jks`
  (not committed — back it up with the password in
  `android/keystore/CREDENTIALS.txt`).

The version code is the commit count, so every commit produces a build that
installs over the one already on a phone. `release/` holds the latest build made
in this workspace; CI publishes the same thing on every push to `main`.

## Install the APK

Open the site (`https://alvi83252-dot.github.io/Anniefy/`) on the phone and tap
**Update** when the app offers it, or copy the APK over and open it. Allow
installing from that source. Android 13+ asks for notification permission on
first launch so playback controls appear in the notification shade.

```bash
adb install -r anniefy-1.0.7.apk
```

## Automatic builds

`.github/workflows/publish.yml` runs on every push to `main` and publishes:

- the website, rebuilt with `npm run build:pages`, to the `gh-pages` branch;
- the signed APK and AAB, rebuilt from the same commit (when the signing
  secrets are set);
- `version.json` plus the APK next to the site, which is what an installed
  phone reads to notice a newer build;
- a `latest` GitHub release carrying the APK and AAB.

Repository secrets (Settings → Secrets and variables → Actions):
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD`. Generate the first one with
`base64 -w0 android/keystore/anniefy-release.jks`. Without those secrets the
website still deploys; only the APK steps are skipped.

Copy the public configuration from `.env.local` into repository secrets as
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_YOUTUBE_API_KEY`,
`VITE_ADMIN_EMAILS` and `VITE_JAM_RELAY_URL` (all optional except the first).
Until `VITE_SUPABASE_URL` exists the pipeline publishes only the app build and
leaves the live site on its current build, so the working cloud setup cannot be
replaced by a local-first one by accident.

## Verify

```bash
sha256sum anniefy-1.0.7.apk anniefy-1.0.7.aab
```

```
0bdb8d7d3d42bc8fc2dea0fe15a80f45847220fb70f40959879b6eb9e505465d  anniefy-1.0.7.apk
18a9bb40922b2a2b5633956d5b7672baa17ca90593de99c952f39c23846b9405  anniefy-1.0.7.aab
```

What was new in 1.0.7 (versionCode 50) — YouTube's official player, with controls:

- YouTube songs play through the **IFrame Player API** instead of a plain frame, so
  play/pause, previous, next, mute and volume all work on the player itself, and a
  playlist keeps its own order.
- The player lives in the app shell's dock: navigating between pages no longer
  recreates it, so a video keeps playing while you browse.
- Unmuted autoplay refused by the browser now shows **Tap to play** rather than
  silently doing nothing; a video whose rights holder disabled embedding says so and
  offers YouTube itself. Audio is never extracted, recorded or re-hosted.

What was new in 1.0.6 (versionCode 49) — the DJ no longer strands the song on a locked screen:

- "Hold the record while the DJ talks" now has its deadline in the native Media3
  service, not in the WebView. Locking the phone during a line used to let the
  voice finish while the song stayed stopped: Android throttles JavaScript
  behind the lock screen, so the line's `end` callback that resumed playback
  never ran.
- The service restores the listener's volume when it puts the record back, so a
  locked screen can no longer leave the song stuck at the DJ's duck level.
- An explicit play, pause, next, previous, stop or new queue cancels the pending
  resume, so the music never starts itself over a newer instruction.

What is new in 1.0.5 (versionCode 48):

- The app is published by CI on every push: website, signed APK and a
  `version.json` manifest, so nothing has to be built by hand.
- The Android app reads that manifest once after launch and offers the newer
  build in a banner and in Settings → **App updates**; installing it replaces
  the app in place, with the library and downloads intact.
- The version code follows the commit count, so a new build always installs over
  the previous one instead of being refused as older.

What was new in 1.0.4 (versionCode 5) — Spotify tokens follow Spotify's own lifecycle:

- A `401` from the Web API now renews the access token once and retries the
  request once, exactly as Spotify documents, instead of telling the listener the
  token expired.
- Renwals are shared: parallel imports and the player reuse one renewal, because
  Spotify rotates the refresh token on use.
- The access token is renewed shortly before its hour is up, and a temporary
  Spotify outage keeps the sign-in for a later attempt instead of discarding it.
  Only a dead refresh token asks the listener to connect again.

What was new in 1.0.3 (versionCode 4) — background and lock-screen playback fixes:

- The native service was given the resume position in milliseconds and treated
  it as seconds, so a restored queue seeked a thousand times too far and seemed
  to end instantly the moment playback resumed with the screen off. It now seeks
  to where you left off.
- Its queue index no longer drifts when a playlist mixes songs Media3 can play
  with songs only a platform player can: the notification, the lock screen and
  the app now agree on which song is playing.

What was new in 1.0.2 (versionCode 3):

- Songs that play in YouTube's frame now offer **YouTube app** in the player
  panel, and the playlist page carries a "Lock the phone?" link — the same
  video or list opens in YouTube's own player, which keeps going with the
  screen off (Premium account), instead of stopping when the phone sleeps.

What was new in 1.0.1 (versionCode 2) over 1.0.0:

- An imported playlist keeps every song it imported, even when none of them has
  an open upload of the same recording yet, so a 49-track Spotify import no
  longer collapses to an empty queue.
- The Spotify player is bundled and configured: the app ships with the Anniefy
  Spotify client id, so Settings → **Spotify player** connects straight to the
  listener's own Premium account with no extra setup.
- When a Spotify-only song is played, the whole run of following Spotify-only
  songs goes to Spotify in one call, so Spotify advances the playlist itself
  while the WebView is throttled or the app is in the background.
- The Media3 player still holds a wake lock (`C.WAKE_MODE_NETWORK`), so songs
  Anniefy streams or downloaded keep playing once the phone is locked.

See [`docs/SPOTIFY.md`](../docs/SPOTIFY.md) for the Spotify setup and its
limits.
If the app was installed from a different signing key (for example a debug
build), uninstall it first — Android refuses the update.

## Notes

- These builds were compiled and signed in this workspace against the real
  catalogue and APIs, but they have **not** been run on a physical handset or
  emulator here. Run the checklist in [`docs/ANDROID.md`](../docs/ANDROID.md)
  before distributing.
- The app is **not** published on Google Play. Publishing requires a developer
  account, closed testing and Google's review — see
  [`docs/PLAY_STORE.md`](../docs/PLAY_STORE.md).
- Never commit the keystore or its password. Losing the key means no updates to
  the same Play listing (enable Play App Signing to protect against this).
