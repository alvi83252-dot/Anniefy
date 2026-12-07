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

`src/lib/speech.ts` speaks through AssemblyAI's text-to-speech API when it can, so
the host sounds like a person rather than a device:

- `POST /v1/speech` on `tts.us.assemblyai.com` with
  `{"text", "voice_id", "encoding": "mp3", "stream": false}` answers `audio/mpeg`,
  which is played through an `Audio` element and revoked when it ends,
- the key stays on the server: `api/voice.ts` is a Vercel function that holds
  `ASSEMBLYAI_API_KEY` and answers `/api/voice`. Nothing secret is bundled, so the
  published JavaScript carries no key,
- on a static host (GitHub Pages, the Android app) there is no function, so a key
  pasted into Settings → **DJ voice** is used directly from the browser; it lives in
  `localStorage` and is sent only to `tts.us.assemblyai.com`,
- the picker lists AssemblyAI's built-in English voices (`aai-kyla` and friends) above the
  device voices; the chosen one is stored as `aa:<voice_id>`,
- a voice cloned from the listener's own recording is offered first in the picker and stored
  as `aa:<voice id>`. It is made from ten to thirty seconds of one person speaking, either by
  `POST /v1/voices` from the app or in AssemblyAI's
  [voice catalog](https://www.assemblyai.com/dashboard/text-to-speech/voices); it needs the
  account's biometric data terms accepted, belongs to the account that made it and expires
  60 days after its consent unless renewed,
- if there is no key, the function is missing, the request fails (401, quota, offline) or
  the device has no speech engine, the same line is spoken by the browser's Web Speech
  voice, or shown as a caption. The music is never left ducked,
- the previous line is cancelled so skipping never stacks voices, and a watchdog timer
  covers Android WebViews that never fire `end`.

Only the line of text goes to AssemblyAI — no account, library or listening data.

`src/store/dj.ts` runs the session. When a new track starts it lowers the player volume
(smoothly) to 18%, speaks the line, then ramps back to the previous volume. Because it
drives the shared player engine, it works with the same queue, Media Session and Android
Media3 service as normal playback.

## Cloning the DJ's voice

Settings → **DJ voice → Your friend's voice** turns a recording the listener already has into
the host's voice. AssemblyAI's dashboard is not needed: its API accepts the clone itself, so
the whole thing happens from the app with the AssemblyAI key saved in Settings.

1. **Upload** an MP4, MP3, M4A, WAV or WebM. `src/lib/voiceSample.ts` reads it on the
device: the browser's decoder handles MP4/AAC directly, and a container it refuses is
played into a `MediaRecorder` instead.
2. **Clean** it — a 90 Hz high-pass removes rumble, a 7.8 kHz low-pass removes hiss, a
compressor evens out the level, a noise gate pulls the room down between phrases, and the
peak is set to −1.5 dBFS. The longest stretch of actual speech (up to 30 s, the most a
catalog clone uses) is kept, so the video's intro music never becomes the voice.
3. **Join takes** — a second or third recording of the same speaker is cleaned the same way and
joined with the first, sharing the 30-second budget, because more coverage of a voice clones
better. Any clip can be dropped before the clone is made.
4. **Record the permission.** Cloning is biometric data. The panel sends nothing until the box
is ticked and the listener has written who agreed; `createAssemblyVoice` refuses without
both, and the attestation travels as the voice's description.
5. **Create it** — `POST https://tts.us.assemblyai.com/v1/voices` (multipart `file`, `name`,
`language`, `consent_attested`, `description`, plus an `Idempotency-Key` header) answers `201`
with the voice's id, slug and a 60-day retention. The account accepts AssemblyAI's biometric
data terms once, in Dashboard → Settings → Data controls; until then the API answers `403`.
6. **Pair it** — a new voice cannot speak until it is paired with the model:
`POST /v1/voices/{id}/pairings` with `{"model": "assemblyai-tts-1"}` answers `201` and
`state: "ready"` about a second later.
7. **Speak** — the id is stored on this device as `aa:<id>` and, with no other picker choice,
becomes the voice of every DJ line.

**Consent.** A cloned voice belongs to the account that made it, is usable only in that
account's data zone, and expires 60 days after its consent unless renewed. Withdrawing
permission is one press: **Remove voice** sends `DELETE /v1/voices/{id}`, so the voice stops
existing at AssemblyAI and the DJ falls back to a library voice.

**Voices already in the account.** The panel also lists the account's own voices —
`GET /v1/voices?scope=owned` — with their language, readiness and consent expiry, and a
single one is adopted as the DJ's voice automatically the first time the panel is opened with
a key saved, so a clone made in the dashboard needs no slug copied anywhere. Renaming one is
`PATCH /v1/voices/{id}` with `{"name": "Anne"}`.

No server of ours is involved: the clip goes from the listener's device straight to
`tts.us.assemblyai.com`, addressed with the key saved in Settings, so this works on GitHub
Pages and in the Android app, not only on Vercel. For an account without a key the panel
keeps the dashboard route — download the cleaned clip, clone it in the
[voice catalog](https://www.assemblyai.com/dashboard/text-to-speech/voices), paste the slug.

**Optional: ElevenLabs.** When the deployment has `ELEVENLABS_API_KEY` and a paid plan, the
panel offers to make the clone itself: `api/clone.ts` calls `POST /v1/voices/add` with the
cleaned WAV (after refusing a request without the consent flag and the attestation,
`400 consent_required`) and `api/voice.ts` voices lines with `provider: "elevenlabs"`
through `POST /v1/text-to-speech/{voice_id}`. Removing that voice deletes it at ElevenLabs
too (`DELETE /v1/voices/{id}`). Instant Voice Cloning needs a Starter plan or above.

## How the host behaves

The personality lives in `src/lib/dj.ts`, still written locally — no language model, no
per-line request:

- **Welcome** once per session, on the first gesture (browsers refuse speech before one).
- **Song intro** before each track: the previous song, the artist, the title, the album, the
year, whether it is one the listener saved.
- **Recommendations** that name the actual next track and artist.
- **Music updates** every so often: an artist the listener keeps playing, the time of day, a
check-in.
- **Playlist intro** when a set starts.

`composeTrackLine` picks **one** line per song rather than stacking them, and
`shouldSpeak` gates it: *quiet* introduces one song in three and never adds asides,
*balanced* introduces every song and adds an aside every other one, *chatty* takes every
option. The DJ never speaks while the player is paused and never queues a song that cannot
play.

`src/store/dj.ts` holds the controls — voice on/off, frequency, voice volume (0–100%, the
music ducks to 18% underneath), announcement toggles for welcome, intros, playlist intros,
recommendations and updates, plus **Skip this line** and **Replay last line**. All of it is
stored in `localStorage` under `anniefy.dj.v1`.

## Limits

- The DJ only queues songs Anniefy can stream itself. An imported playlist is offered as a
  set anyway: its songs are matched to open uploads when the set starts, and any that never
  match stay out. Spotify's player is never embedded to cover the gap.
- For an imported playlist the DJ asks first — **Play it in order** or **Mix it with my
  taste** — and says the question out loud as its opening line.
- Without a key the speech depends on the platform's installed voices: desktop Chrome and
  Edge, Android and iOS all ship one; a bare WebView without a TTS engine shows captions.
- ElevenLabs' TTS is billed per character ($15 per 1M characters at the time of writing),
  so heavy use costs money; the free allowance is metered and the DJ then continues on the
  device voice.
- The first line must follow a tap (the **Start the DJ** button), which every browser
  requires before it will play audio or speech.
