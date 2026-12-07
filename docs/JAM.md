# Jam sessions

A jam lets several people build one queue while a single device plays the audio,
the way Spotify Jam works.

## How it works

1. The host opens **Jam** (sidebar, the QR button in the player bar, or the phone
   header) and taps **Start a jam**.
2. The page shows a QR code and a six-character code. Guests scan the code or
   type it in; the link opens `…/jam/<CODE>`.
3. Guests add songs with the **•••** menu or by swiping a row to the right. Those
   tracks are sent to the host, who queues and plays them.
4. Guests can skip. Audio always plays on the host's device.

## Relay

Anniefy is a static app, so jam rooms travel over MQTT 3.1.1 inside a WebSocket.
`src/lib/jamRelay.ts` implements the small slice of the protocol needed
(CONNECT, SUBSCRIBE, PUBLISH at QoS 0, PINGREQ) so there is no dependency and no
account.

Brokers are tried in order until one connects:

1. `VITE_JAM_RELAY_URL` when set (see `.env.example`)
2. `wss://broker.hivemq.com:8884/mqtt`
3. `wss://broker.emqx.io:8084/mqtt`

Tabs on the same device also exchange messages over `BroadcastChannel`, so a jam
keeps working between tabs even when the network blocks WebSockets.

## What is shared

Only the jam code, a display name and the queue's display fields (title, artist,
cover, duration) plus the current index. Stream URLs, licences and permalinks
never leave the host. Nothing about the listener is uploaded, and the room
disappears when everyone closes the app.

Public brokers are best treated as ephemeral: use `VITE_JAM_RELAY_URL` with your
own broker for a private deployment.

## Data use

A jam is event-driven, so it is cheap on mobile data:

- The host publishes a snapshot only when the queue, the index or play/pause
  change, at most once every 1.2 seconds. Position ticks are never sent.
- A snapshot carries at most 60 queue entries, and a long host queue is sent as
  a window that starts at the current song.
- Guests say hello on connect (and every 25 seconds as a keepalive); the host
  answers at most once every 8 seconds, however many phones are in the room.

## Untrusted input

Every frame from the relay is treated as hostile. `sanitizeJamMessage` in
`src/lib/jamRelay.ts` rebuilds each message from known fields only, bounds every
string and number, caps the queue at 60 entries, and accepts only absolute
`https:` URLs — so a forged `javascript:` link or a `data:` cover cannot reach
the DOM, and a hostile frame cannot be huge. Frames over 24 KB are dropped
before parsing, and each sender is rate-limited to 30 messages per 5 seconds,
which stops a flood from freezing a room.

## Songs that cannot stream

A track with no independent audio cannot be played by the host, so it is rejected
with a toast instead of silently entering the queue.
