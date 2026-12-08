# Installable Anniefy builds

| File | Purpose |
| --- | --- |
| `anniefy-1.0.0.apk` | Signed release APK — install directly on an Android phone |
| `anniefy-1.0.0.aab` | Android App Bundle — upload to Google Play |

- Package: `com.anniefy.music` · versionCode `1` · versionName `1.0.0`
- minSdk 24 (Android 7.0) · targetSdk 36
- Signed with the local upload key in `android/keystore/anniefy-release.jks`
  (not committed — back it up with the password in
  `android/keystore/CREDENTIALS.txt`).

## Install the APK

```bash
adb install -r anniefy-1.0.0.apk
```

Or copy it to the phone, open it, and allow installing from that source. Android
13+ will ask for notification permission on first launch so playback controls
appear in the notification shade.

## Verify

```bash
sha256sum anniefy-1.0.0.apk anniefy-1.0.0.aab
```

```
ea03299d9c787f432dce25f1d759d40e9f3f0f5a9b00da9bc66c1fbc0dd976e8  anniefy-1.0.0.apk
7cea5ad3a356f1059c80e1953292dcb431d33e56e4fb02e1c7f89a9b3b8452fc  anniefy-1.0.0.aab
```

These binaries carry two playback changes: the Media3 player holds a wake lock
(`C.WAKE_MODE_NETWORK`), so a song keeps playing once the phone is locked, and
Settings → **Spotify player** can play a song through Spotify's Web Playback SDK
on the listener's own Premium account (see [`docs/SPOTIFY.md`](../docs/SPOTIFY.md)).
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
