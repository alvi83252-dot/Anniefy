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
77935916d30c9277a91876e46f7a94a9bb85956d700144101bc88083ccd1acaf  anniefy-1.0.0.apk
b2a5c4cc688180cfd1609be4b5099127099158563d7bc6d335ee7610219ce857  anniefy-1.0.0.aab
```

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
