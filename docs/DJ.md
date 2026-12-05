# Anniefy DJ

The DJ is a radio host built into the player. It picks a set from the listener's music,
introduces each song out loud, and keeps the music under its voice while it talks.

## Where it gets its music

`src/lib/dj.ts` builds the sets the DJ can run:

- **Your mix** — liked songs, the imported Cafe playlist, recent plays and the bundled
  catalogue, ranked around what the listener actually plays.
- **Cafe** — the listener's imported Spotify playlist (the 34 tracks that stream in full
  from independent uploads).
- **Any playlist in the library** — user playlists and matched imports.
- **Liked Songs** and **Recently played**.

`planDjQueue` drops anything without an audio URL, removes duplicates, weaves favourites
through the running order and keeps the same artist from landing twice in a row. Nothing
in a DJ set can fail to play, and nothing is opened in another app or tab.

When a set gets within two songs of the end, the DJ adds three more from the same source,
so it behaves like radio rather than a playlist that stops.

## What it says, and where the words come from

`buildOpening` and `buildIntro` write the lines locally from:

- the song (title, artist, year, whether it is a full upload),
- the previous song in the set,
- the listener's history (a song played three or more times is called out),
- liked songs, the source playlist's name and the time of day.

There is no language model, no API key and no network request: the same inputs would
produce the same line. Nothing about the listener leaves the device.

## How it speaks

`src/lib/speech.ts` speaks through ElevenLabs when a key is available, so the host sounds
like a person rather than a device:

- `POST /v1/text-to-speech/{voice_id}` with `eleven_turbo_v2_5` returns MP3 for the line,
  which is played through an `Audio` element; the track is revolved when it ends,
- the key is read from `localStorage` (Settings → **DJ voice**) or, for development only,
  from `VITE_ELEVENLABS_KEY`. A stored key always wins, so a key never has to be bundled
  into the published site,
- the DJ picker lists the account's ElevenLabs voices (fetched from `/v1/voices`) after the
  device voices; the chosen one is stored in `localStorage` as `el:<voice_id>`,
- if there is no key, the request fails (bad key, quota, offline) or the device has no
  speech engine, the same line is spoken by the browser's Web Speech voice, or shown as a
  caption. The music is never left ducked,
- the previous line is cancelled so skipping never stacks voices, and a watchdog timer
  covers Android WebViews that never fire `end`.

Only the line of text goes to ElevenLabs — no account, library or listening data.

`src/store/dj.ts` runs the session. When a new track starts it lowers the player volume
(smoothly) to 18%, speaks the line, then ramps back to the previous volume. Because it
drives the shared player engine, it works with the same queue, Media Session and Android
Media3 service as normal playback.

## Limits

- The DJ only queues songs Anniefy can stream itself. Songs that only exist in the Spotify
  player (64 of the 98 Cafe tracks) stay on the playlist page's embedded player and are not
  part of a DJ set.
- Without a key the speech depends on the platform's installed voices: desktop Chrome and
  Edge, Android and iOS all ship one; a bare WebView without a TTS engine shows captions.
- ElevenLabs' free tier is metered in credits (roughly ten minutes of audio a month), so a
  long listening session can run out — the DJ then continues on the device voice.
- The first line must follow a tap (the **Start the DJ** button), which every browser
  requires before it will play audio or speech.
