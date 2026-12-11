# Installable Anniefy builds

| File | Purpose |
| --- | --- |
| `anniefy-1.0.3.apk` | Signed release APK — install directly on an Android phone |
| `anniefy-1.0.3.aab` | Android App Bundle — upload to Google Play |

- Package: `com.anniefy.music` · versionCode `4` · versionName `1.0.3`
- minSdk 24 (Android 7.0) · targetSdk 36
- Signed with the local upload key in `android/keystore/anniefy-release.jks`
  (not committed — back it up with the password in
  `android/keystore/CREDENTIALS.txt`).

## Install the APK

```bash
adb install -r anniefy-1.0.3.apk
```

Or copy it to the phone, open it, and allow installing from that source. Android
13+ will ask for notification permission on first launch so playback controls
appear in the notification shade.

## Verify

```bash
sha256sum anniefy-1.0.3.apk anniefy-1.0.3.aab
```

```
63c31c4a85e13fac8575b5c562975fb4ba170ff58729c38e1bad526e8725c34f  anniefy-1.0.3.apk
444e34a8fd6f862aef95460c43f5d5cb897484c302619dba6abec12ae400f291  anniefy-1.0.3.aab
```

What is new in 1.0.3 (versionCode 4) — background and lock-screen playback fixes:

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
