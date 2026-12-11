# Installable Anniefy builds

| File | Purpose |
| --- | --- |
| `anniefy-1.0.1.apk` | Signed release APK — install directly on an Android phone |
| `anniefy-1.0.1.aab` | Android App Bundle — upload to Google Play |

- Package: `com.anniefy.music` · versionCode `2` · versionName `1.0.1`
- minSdk 24 (Android 7.0) · targetSdk 36
- Signed with the local upload key in `android/keystore/anniefy-release.jks`
  (not committed — back it up with the password in
  `android/keystore/CREDENTIALS.txt`).

## Install the APK

```bash
adb install -r anniefy-1.0.1.apk
```

Or copy it to the phone, open it, and allow installing from that source. Android
13+ will ask for notification permission on first launch so playback controls
appear in the notification shade.

## Verify

```bash
sha256sum anniefy-1.0.1.apk anniefy-1.0.1.aab
```

```
e110d08ce46ab3f786fa079b4835b3a4c189d0d69fb36020837b6ed2791a4e00  anniefy-1.0.1.apk
3e8270716b3297afbeef2fdbb5f6ecbad113d50353ff9622a86bf09c5ddb9ab9  anniefy-1.0.1.aab
```

What is new in 1.0.1 (versionCode 2) over 1.0.0:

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
