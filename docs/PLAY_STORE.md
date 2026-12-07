# Google Play Store preparation

Nothing here has been submitted. Publishing requires a Google Play Developer
account, identity verification, testing and Google's review — only Google can
approve the app. This document is the checklist and the copy to paste.

## Requirements as of December 2026

Verify at <https://support.google.com/googleplay/android-developer> before you
submit; Google changes these periodically.

- **Target API 36** for new apps and updates (from 31 Aug 2026). This build uses
  `compileSdk`/`targetSdk` 36.
- **Android App Bundle (.aab)** is mandatory for new apps. APK is for direct
  install/testing only.
- **Play App Signing** is mandatory for new apps (Google holds the app signing
  key; you keep an upload key).
- **Privacy policy URL** is mandatory (hosted copy: `public/privacy.html`).
- **Data safety** form and **content rating** questionnaire are mandatory.
- **Account deletion:** apps that let users create accounts must offer in-app
  deletion *and* a web link where deletion can be requested. In-app: Settings →
  Delete account. Web: the privacy page, section “Deleting your data”.
- **New personal developer accounts** must run a closed test with **at least 12
  testers for 14 continuous days** before applying for production access.
  Organisation accounts are exempt.
- Developer registration is a **one-time US$25** fee; identity verification can
  take a few days.

## Assets in this repository

| Asset | File | Notes |
| --- | --- | --- |
| App icon 512×512 | `play-assets/play-icon-512.png` | 32-bit PNG, no transparency |
| Feature graphic 1024×500 | `play-assets/feature-graphic-1024x500.png` | No device frames |
| Phone screenshots | `play-assets/screenshots/` | 1080×1920, captured from the real build |
| Adaptive launcher icon | `android/app/src/main/res/mipmap-*` | Generated from `resources/icon.png` |
| Splash screen | `android/app/src/main/res/drawable-*` | Generated from `resources/splash.png` |

Regenerate with `npm run assets` (PWA/Play artwork) and
`npm run assets:android` (launcher icons and splash densities).

Play needs at least 2 phone screenshots, 16:9 or 9:16, 320–3840 px.
`npm run assets:screenshots` captures them from a production build.

## Store listing

**App name (30 chars)**
```
Anniefy — music, unfenced
```

**Short description (80 chars)**
```
Free independent music: full tracks, unlimited playlists, no subscription.
```

**Full description**
```
Anniefy is a free-first music streaming app for independent, artist-uploaded
music. Discover new artists, build unlimited playlists and listen to full tracks
without a subscription.

LISTEN WITHOUT LIMITS
• A persistent player with play/pause, skip, seek, shuffle and repeat
• Background playback, lock-screen and notification controls
• A full-screen player with large artwork and one-tap queue control
• Your last queue and position are restored when you come back

DISCOVER
• Trending, underground and eleven genre rooms with mood filters
• Curated shelves and editorial playlists
• Artist pages with top tracks and releases
• Search across songs, artists and playlists

YOUR LIBRARY
• Liked Songs and Recently Played
• Unlimited playlists with covers, reordering, public or private sharing
• Import a Spotify playlist and match each song to a playable independent upload
• Follow artists and get recommendations from what you actually listen to

FREE, AND HONEST ABOUT IT
• Playable music is uploaded and licensed by the artists on the open Audius
  network; every track links back to the original upload
• Imported tracks without an independent upload open in Spotify instead of
  pretending to stream
• No ads, no subscription, no selling your data

Anniefy is an independent project. It is not affiliated with, endorsed by or
sponsored by Spotify, Audius or any rights holder. Music rights remain with the
artists.
```

**Category:** Music & Audio
**Tags:** Music, Playlists, Independent artists
**Contact email:** your support address
**Privacy policy:** `https://<your-host>/privacy.html`

## App content declarations

- **Ads:** No.
- **In-app purchases:** No.
- **App access:** All features are reachable after an in-app sign-up. Provide the
  reviewer with: “Open the app → Create account (any email, 8+ character
  password). No credentials are pre-seeded. The first account on a device is the
  administrator.” If you add server-side accounts later, supply test credentials.
- **Content rating (IARC):** answer the questionnaire honestly. Expected result:
  Everyone / PEGI 3 — the catalogue is music; imported tracks may carry explicit
  lyrics, so answer “yes” to explicit content and expect a maturity rating.
- **Target audience:** 13+ (not designed for children).
- **News app:** No.
- **COVID-19 apps:** No.
- **Data safety:** see below.
- **Government app:** No.
- **Financial features:** None.

## Data safety answers (matches the current build)

| Question | Answer |
| --- | --- |
| Does your app collect or share any required user data types? | No, not with the developer. Accounts, playlists, likes and history are stored **locally on the device** and never sent to an Anniefy server. |
| Is all user data encrypted in transit? | Yes — all network calls are HTTPS. |
| Do you provide a way to request data deletion? | Yes — in-app (Settings → Delete account) and on the privacy page. |
| Third parties | Streams and artwork are requested directly from Audius and the artist CDNs, and an imported Spotify playlist is matched to open uploads of the same recording and played by the app itself. Those providers see the device's IP and standard request headers. Disclose them in the privacy policy (already done). |

If you later add the Supabase backend for cross-device sync, the answers change:
email, name and user content become “collected”, and you must declare purpose and
deletion handling.

## Music licensing declaration

Play requires that you have the rights to the content you distribute. In this app:

- Tracks marked “Artist-uploaded · Audius” are streamed from Audius, licensed by
  the uploading artist. Attribution and a link to the original upload are shown.
- An imported Spotify playlist is matched to full, openly licensed uploads of the
  same recording; a song with no open upload is left out rather than played from
  another service. Spotify's terms do not permit third-party streaming, so the
  app never re-hosts, proxies or embeds that audio.
- Administrator-published uploads require a licence record before publishing.
- No Spotify audio is downloaded, cached or re-hosted, and Spotify's player is not
  embedded anywhere in the app.

Before submitting, decide whether your catalogue is defensible: an app that
aggregates other platforms' embeds can be removed if a rights holder
complains. The safest submission is the Audius-only catalogue with the Spotify
embed treated as an outbound link.

## Submission steps

1. Create the developer account, pay the fee, complete identity verification.
2. **Create app:** name, default language, app/game = app, free.
3. **Set up → App content:** privacy policy URL, ads = no, content rating,
   target audience, data safety, app access instructions.
4. **Release → Testing → Internal testing:** upload
   `android/app/build/outputs/bundle/release/app-release.aab`, add yourself as a
   tester, install from the opt-in link and run the checklist in
   `docs/ANDROID.md`.
5. **Closed testing:** add 12+ testers, keep it running for 14 continuous days
   (personal accounts), collect feedback, fix and re-upload.
6. **Apply for production:** complete the production access questionnaire, then
   create a production release with the same AAB (or a higher versionCode).
7. Complete the store listing: screenshots, feature graphic, descriptions,
   contact details, countries, pricing (free).
8. Submit for review. Review typically takes a few days; the first review can
   take longer. **The app is not published until Google approves it.**

## Versioning

`android/app/build.gradle`: `versionCode 1`, `versionName "1.0.0"`.
For every upload, increment `versionCode` by at least 1 (Play rejects duplicates)
and keep `versionName` human-readable. Mirror the version in `package.json`.

## Manual steps that remain

- Create the Play Developer account and pay the fee.
- Host the privacy policy (GitHub Pages already serves `privacy.html`) and paste
  its URL into Play Console.
- Capture/confirm the screenshots and feature graphic.
- Generate the upload keystore and store it safely (`docs/ANDROID.md`).
- Run the device checklist in `docs/ANDROID.md`; the build in this repository was
  compiled, not exercised on a physical handset.
- Decide on the final app id (`com.anniefy.music` is a placeholder brand id) and
  the support email.
