# Anniefy privacy policy

Last updated: 5 December 2026

Anniefy is a music player. It does not run an account server and does not
collect analytics. This page explains exactly what is stored and what leaves
your device. The hosted version used for the Play Store listing is
[`public/privacy.html`](../public/privacy.html).

## What stays on your device

- Account name, email address, password **hash** (PBKDF2-SHA256, 150k
  iterations, random salt — the password itself is never stored), avatar and
  role.
- Playlists, liked songs, followed artists, listening history and recent
  searches.
- Player queue, position, volume, shuffle and repeat preferences.
- A Spotify access token, if you import a playlist. It is kept in session
  storage for the current tab and is cleared when the tab closes.

All of this lives in the browser/WebView storage on your device. Deleting the
account in Settings removes it. Clearing site data or uninstalling the app also
removes it.

## What is sent over the network

Anniefy has no backend of its own; requests go directly from your device to the
services that provide music and artwork:

| Service | Purpose | What it receives |
| --- | --- | --- |
| `api.audius.co` and Audius content nodes | Catalogue search and audio streaming | Your IP address and the request (search terms, track ids) |
| Artist/artwork CDNs | Album art and audio files | Your IP address |
| `open.spotify.com` | Official Spotify embed for imported tracks that have no independent upload | Your IP address; Spotify's player may set its own cookies in that frame |
| `api.spotify.com` (optional import) | Reads playlist metadata with the token you provide | Your token and the playlist id |
| Google Fonts | Typography | Your IP address |

There is no Anniefy analytics, advertising or tracking SDK. Your library is not
uploaded anywhere.

The Android app requests the network permission, a foreground-service
permission (for background playback) and notification permission (for the media
notification). It does not request storage, contacts, location, camera or
microphone access.

## Children

Anniefy is not directed at children under 13 and does not knowingly store data
from them.

## Your choices

- **Export:** Settings → Export library downloads your library as JSON.
- **Delete:** Settings → Delete account removes the account and its library from
  the device.
- **Clear history / searches / queue:** Settings → Your data.
- **Uninstall** the app or clear site data to remove everything.

## Deleting your data

Open Anniefy → Settings → Delete account. This is immediate and complete: there
is no server-side copy to remove. If you cannot access the app, clearing the
app's storage (Android Settings → Apps → Anniefy → Storage → Clear data) has the
same effect.

## Changes

If a future version adds a backend (for example cross-device sync), this policy
will be updated before that feature ships and the Play Store data-safety form
will be revised.

## Contact

Use the contact address on the store listing or the in-app Submit page.
