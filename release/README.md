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
04a447b158f6b4f888fe556c2a5c86cd69756ca5f42365d375bd45ce928fed8a  anniefy-1.0.0.apk
d4292088fd2b711fb61643a8f51a8679785b232da849dd2c7768a5b30ede811a  anniefy-1.0.0.aab
```

These binaries were rebuilt after the screen-off fix: the Media3 player now holds
a wake lock (`C.WAKE_MODE_NETWORK`), so a song keeps playing once the phone is
locked. If the app was installed from a different signing key (for example a
debug build), uninstall it first — Android refuses the update.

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
