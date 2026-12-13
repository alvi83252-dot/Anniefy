# Anniefy on Android

Anniefy is one codebase: the React app in `src/` is the website, the PWA and the
Android UI. Capacitor wraps the built `dist/` in a native shell, and a Media3
service owns playback on the device so music keeps playing when the WebView is
backgrounded or the screen is off.

```
React UI (src/) ──► src/lib/audio.ts ──► src/lib/nativePlayback.ts
                                             │ Capacitor plugin (JS bridge)
                                             ▼
                        android/.../NativePlaybackPlugin.java
                                             ▼
                        android/.../PlaybackService.java
                        ExoPlayer + MediaSession
                                             ▼
                     Notification · lock screen · Bluetooth · headphones
```

- **App id:** `com.anniefy.music` (change it in `capacitor.config.ts`,
  `android/app/build.gradle` and the Java package before your first upload — it
  can never change after publishing).
- **Web assets:** bundled into the APK from `dist/`. The app talks to the same
  APIs as the site (Audius catalogue, artwork CDNs); there is no separate demo
  backend.
- **Web player:** untouched. Every native call is behind
  `nativePlayback.available`, which is false in a browser.

## Prerequisites

| Tool | Version |
| --- | --- |
| Node | 24+ |
| JDK | 21 (Capacitor 8 / AGP 8.13) |
| Android SDK | platform 36, build-tools 36.0.0 |
| Android Studio | Otter 2025.2.1+ (optional, for device runs and the SDK manager) |

Command-line only (no Android Studio) works: point `ANDROID_HOME` at an SDK that
contains `platforms/android-36` and `build-tools/36.0.0`.

```bash
export JAVA_HOME=/path/to/jdk-21
export ANDROID_HOME=/path/to/android-sdk
```

## Build

```bash
npm install
npm run assets            # regenerate PWA icons, splash and Play artwork
npm run assets:android    # regenerate launcher icons + splash densities
npm run android:sync      # vite build + cap sync android
npm run android:debug     # debug APK  → android/app/build/outputs/apk/debug/
npm run android:apk       # release APK → android/app/build/outputs/apk/release/
npm run android:aab       # release AAB → android/app/build/outputs/bundle/release/
```

`npm run android:open` opens the project in Android Studio. To install on a
connected device: `adb install -r android/app/build/outputs/apk/release/app-release.apk`.

After changing only web code, `npm run android:sync` is enough (no Gradle
clean needed).

### Built artifacts

`release/anniefy-1.0.5.apk` (9.9 MB) and `release/anniefy-1.0.5.aab` (9.6 MB)
were built here from this source and signed with the local upload key:

```
package: com.anniefy.music  versionCode: 48  versionName: 1.0.5
minSdk 24  targetSdk 36
apksigner: Signer #1 CN=Anniefy, O=Anniefy, C=US
```

The version code is `git rev-list --count HEAD`, so every commit produces a
build that installs over the previous one. Set `ANDROID_VERSION_CODE` /
`ANDROID_VERSION_NAME` to override both.

The bundle is built from `.env.local`, so it carries `VITE_SPOTIFY_CLIENT_ID`
and the Spotify player works without the listener pasting a client id.

They compile and package cleanly, but they were **not** launched on a device or
emulator in this environment — run the checklist below before distributing.
See `release/README.md` for install instructions and checksums.

### Automatic builds and updates

`.github/workflows/publish.yml` builds and publishes both halves of the app on
every push to `main`:

1. type check and unit tests;
2. the app shell (`npm run build`, base `/`) and `cap sync`;
3. the signed APK and AAB, from the `ANDROID_*` signing secrets;
4. the website (`npm run build:pages`, base `/Anniefy/`);
5. `dist/version.json` and the APK beside it, both deployed to `gh-pages`;
6. a `latest` GitHub release carrying the APK and AAB.

The app reads `version.json` a few seconds after launch (`src/lib/appUpdate.ts`,
`src/store/update.ts`). A higher `versionCode` shows a banner and a row in
Settings → **App updates**; tapping it opens the APK, which installs over the
old build because it is signed with the same key and carries a higher version
code. Nothing installs without the listener confirming it — Android does not
allow silent self-updates outside Play. Point the check elsewhere with
`VITE_UPDATE_CHANNEL`.

The workflow skips the Android steps when the signing secrets are absent, so a
fork still deploys its website. Add the secrets in Settings → Secrets and
variables → Actions; `ANDROID_KEYSTORE_BASE64` is
`base64 -w0 android/keystore/anniefy-release.jks`.

## Signing

Release builds read `android/keystore.properties`, which is **git-ignored**.
Without it, Gradle builds an unsigned release (or you use the debug build).

```bash
mkdir -p android/keystore
keytool -genkeypair -v \
  -keystore android/keystore/anniefy-release.jks \
  -alias anniefy \
  -keyalg RSA -keysize 4096 -validity 10000
```

`android/keystore.properties`:

```properties
storeFile=keystore/anniefy-release.jks
storePassword=…      # generated locally, never committed
keyAlias=anniefy
keyPassword=…
```

Rules:

- Never commit the `.jks` or `keystore.properties` (`*.jks`, `*.keystore`,
  `android/keystore*` are in `.gitignore`).
- Back the keystore up twice, offline. Losing it means you cannot ship an update
  to the same listing. With **Play App Signing** enabled, Google holds the
  upload/app signing keys and a lost upload key can be reset — enable it.
- The password is not recoverable. Store it in a password manager.
- Do not put signing passwords in `VITE_` variables, CI logs or issue trackers.

## Native playback behaviour

`PlaybackService` is a `MediaSessionService`:

- **Background playback** — the service is a foreground service with
  `foregroundServiceType="mediaPlayback"`; audio continues while the app is
  backgrounded or killed from Recents while playing.
- **Screen off** — the player holds a partial wake lock
  (`setWakeMode(C.WAKE_MODE_NETWORK)`), so locking the phone does not let the
  CPU or the radio sleep under a stream that is still arriving.
- **Notification + lock screen** — Media3 derives both from the `MediaSession`:
  title, artist, album art, play/pause, previous/next, seek.
- **Audio focus** — ExoPlayer handles audio focus (`setAudioAttributes(..., true)`);
  calls, alarms and other apps duck or pause it.
- **Headphone disconnect** — `setHandleAudioBecomingNoisy(true)` pauses playback.
- **Audio session** — `MediaSession` + `MediaButtonReceiver` handle headset and
  Bluetooth buttons.
- **Recovery** — queue and index are persisted in `localStorage`; on launch the
  JS engine hands the queue back to the service. Errors surface in the UI and
  playback moves to the next track.
- **Notifications on Android 13+** need `POST_NOTIFICATIONS`, requested once at
  first launch. Declining does not stop playback, but the notification is hidden.

Permissions requested: `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`,
`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS`.
No storage, contacts, location or microphone access.

## Offline downloads

A song Anniefy streams itself can be saved to the device from its ⋯ menu. The
`OfflineAudio` plugin (`OfflineAudioPlugin.java`) downloads it to
`filesDir/offline/` — app-private, no storage permission — and the JS library
keeps only the metadata. Playback then hands Media3 the `file://` URI instead of
the network URL, so with no connection the notification, lock-screen controls,
headset buttons and Bluetooth skip all keep working exactly as they do online.

- A song that belongs to YouTube's or Deezer's own catalogue is never offered for
download: its audio is not Anniefy's to copy.
- Files are named after the track id plus a real extension (`.mp3`, `.m4a`, …) so
  Media3 picks the right extractor without a MIME hint.
- Removing a download deletes the file and its metadata; Settings shows the count
  and total size and can clear everything.

## Testing

Automated checks in this repository cover the web app (`npm test`, `npm run
smoke`). The Android checklist below needs a device or emulator; run
`npx cap run android` or `adb install` first.

| # | Test | Expected |
| --- | --- | --- |
| 1 | Cold launch | Branded splash → home feed, no white flash, no stuck splash |
| 2 | Sign up | Account created, library empty, session persists |
| 3 | Sign in / sign out | Session survives app restart; sign out clears only the session |
| 4 | Search | Debounced results, recent searches saved |
| 5 | Album / artist / playlist | Artwork, track lists, back navigation works |
| 6 | Create playlist, add songs | Appears in Library and the sidebar |
| 7 | Like a song | Liked Songs updates immediately |
| 8 | Play a track | Audio starts, mini-player shows progress |
| 9 | Navigate between screens | Audio keeps playing, mini-player persists |
| 10 | Press Home / lock screen | Playback continues, notification appears |
| 11 | Notification controls | Play, pause, next, previous all work |
| 12 | Lock-screen controls | Same, plus artwork and title/artist |
| 13 | Headphone unplug (Bluetooth off) | Playback pauses |
| 14 | Incoming call | Audio pauses/ducks and resumes after |
| 15 | Hardware back | Closes player/queue first, then navigates, then minimises |
| 16 | Airplane mode | Offline message; library and UI still usable |
| 17 | Reconnect | Playback and discovery resume without restart |
| 18 | Kill and reopen while playing | Playback continues; UI re-syncs queue and position |
| 19 | Rotate / small screen | Portrait locked, no horizontal scrolling |
| 20 | Deep link / shortcut | Opens the right screen |

Emulator note: use a Google APIs system image with network access; audio output
and lock-screen media controls are visible on the emulator's lock screen.

## Future iPhone build

No iOS project exists, and none was added. The architecture is already
Capacitor-shaped so it can be added later without touching the website:

- `capacitor.config.ts` is shared; `npx cap add ios` would create `ios/`.
- Every native call is behind `nativePlayback.available` / `isNativeApp()`, so a
  platform without the plugin falls back to the HTML5 engine.
- The UI, navigation, mini-player and full-screen player are platform-agnostic
  React; only the shell (status bar, splash, back button) is Android-specific.
- For iOS playback, either keep the HTML5 engine with the `audio` background
  mode (`UIBackgroundModes`) plus the Media Session API, or write the same
  plugin shape around `AVPlayer`/`MPNowPlayingInfoCenter` — the JS contract in
  `src/lib/nativePlayback.ts` does not need to change.

## What keeps playing when the screen locks

The app has exactly one player that can run in the background: the Media3
session in `PlaybackService`. It is a foreground service with a media
notification, lock-screen Play/Pause/Next/Previous, audio focus, a partial wake
lock and `WAKE_MODE_NETWORK`, so the WebView can be suspended without stopping
the sound. The web app never touches it: in a browser the same buttons drive the
HTML5 engine.

| Where the audio comes from | Screen locked | Why |
| --- | --- | --- |
| Audius artist uploads | Continues | MP3/stream played by the Media3 service |
| Internet Archive, Wikimedia Commons, Jamendo | Continues | Licensed open audio, same service |
| A song saved for offline use | Continues | Local `file://` audio, same service |
| YouTube, including Spotify imports matched to YouTube | Stops | The official IFrame player has no background mode, and pulling its audio out is not allowed |
| Spotify Web Playback SDK (opt-in, Premium) | Stops | It streams inside the WebView, which Android throttles |
| Deezer widget | Stops | It is an iframe |

A YouTube song is not lost when the phone locks: the dock now saves the second
it reached and seeks back to it when the player comes back, so unlocking or
reopening the app resumes the same song at the same place. For listening with
the screen off, use the **YouTube app** button in the dock (YouTube Premium
keeps playing with the screen off), or play songs Anniefy streams itself.

### Testing it on a phone

1. Install the release APK and grant the notification permission.
2. Play a song from a shelf or an Audius playlist (not a Spotify or YouTube import).
3. Lock the phone. Sound must continue and the lock screen must show the song
   with Play/Pause and Next/Previous.
4. Call the phone from another device. The music pauses, then resumes by itself
   when the call ends.
5. Open another app, then return. The same song must still be playing at the
   right second.
6. On Xiaomi, Redmi, OnePlus, Samsung and Huawei, set the app's battery use to
   **Unrestricted** first; those systems freeze background media otherwise.

## Troubleshooting

- **`SDK location not found`** — set `ANDROID_HOME` or add `sdk.dir` to
  `android/local.properties` (git-ignored).
- **`invalid source release: 21`** — Gradle is running on JDK 17; set
  `JAVA_HOME` to JDK 21.
- **No notification** — grant notification permission on Android 13+ and check
  that battery optimisation is not restricting the app.
- **Playback stops when the app is swiped away** — expected only when paused;
  while playing the foreground service keeps the session alive.
- **Audio stops when the screen locks** — that is the wake mode at work; make
  sure the phone has a build made after `setWakeMode` was added (an older APK
  reinstalls the old behaviour). On Xiaomi/Redmi, OnePlus, Samsung and Huawei,
  also set Anniefy's battery usage to **Unrestricted** (Settings → Apps →
  Anniefy → Battery); those power savers freeze media services on lock.
- **The DJ keeps talking on the lock screen but the song does not come back** —
  fixed in 1.0.6: the “hold the record, then resume it” deadline is a timer on
  the Media3 service, not a WebView callback, so every DJ line now restores the
  song (and the listener's volume) even when Android throttles JavaScript behind
  a locked screen.
- **A song from the Tate McRae or car-mix lists stops on lock** — expected
  while it plays in YouTube's iframe, which has no background playback. Tap
  **YouTube app** in the player panel (or the "Lock the phone?" link on the
  playlist page): the same video opens in YouTube's own player, which keeps
  going with the screen off on a Premium account. Only songs Anniefy streams
  itself (or downloaded ones) keep going unlocked out of the box. With the Spotify player on, the hand-off gives Spotify the whole run of
  Spotify-only songs in one call, so Spotify advances through them itself while
  the WebView is throttled — but the run still needs a connection and the app to
  stay alive.
- **White screen after update** — run `npm run android:sync` so the WebView
  bundle matches the native code, then reinstall.
