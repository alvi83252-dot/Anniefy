import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toDataURL } from 'qrcode';
import { Check, Copy, QrCode, SkipForward, Users, X } from 'lucide-react';
import type { Track } from '../types';
import { cn } from '../lib/cn';
import { normalizeJamCode, type JamRelayStatus } from '../lib/jamRelay';
import { useJam } from '../store/jam';
import { usePlayer } from '../store/player';
import { useApp } from '../store/app';
import { Badge, Cover, Empty, EqBars } from '../components/ui';

function statusLabel(status: JamRelayStatus): string {
  if (status === 'live') return 'Connected';
  if (status === 'connecting') return 'Connecting…';
  if (status === 'offline') return 'Reconnecting…';
  return 'Not connected';
}

/** Rows drawn for a jam queue; a long host queue stops at this many. */
const VISIBLE_QUEUE = 60;

const JamQueue = memo(function JamQueue({ queue, index }: { queue: readonly Track[]; index: number }) {
  if (queue.length === 0) {
    return (
      <p className="px-2 py-4 text-sm text-fog">
        The queue is empty. Add songs with the ••• menu, or swipe a row to the right.
      </p>
    );
  }

  const visible = queue.slice(0, VISIBLE_QUEUE);

  return (
    <ol className="space-y-0.5">
      {visible.map((track, position) => (
        <li
          key={`${track.id}-${position}`}
          className={cn(
            'flex items-center gap-3 rounded-lg px-2 py-1.5',
            position === index && 'bg-raised/70',
          )}
        >
          <span className="grid w-5 shrink-0 place-items-center text-[11px] tabular-nums text-fog/70">
            {position === index ? <EqBars /> : position + 1}
          </span>
          <Cover src={track.art} alt={track.title} className="h-9 w-9" rounded="rounded-md" />
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate text-sm', position === index && 'text-mint')}>{track.title}</span>
            <span className="block truncate text-[11px] text-fog">{track.artist}</span>
          </span>
          {position === index ? (
            <span className="shrink-0 text-[10px] uppercase tracking-wider text-mint">Now</span>
          ) : null}
        </li>
      ))}
      {queue.length > visible.length ? (
        <li className="px-2 pt-3 text-[11px] text-fog">
          and {queue.length - visible.length} more in the host&apos;s queue
        </li>
      ) : null}
    </ol>
  );
});

export function JamPage() {
  const { code = '' } = useParams();
  const role = useJam((state) => state.role);
  const jamCode = useJam((state) => state.code);
  const status = useJam((state) => state.status);
  const hostName = useJam((state) => state.hostName);
  const peers = useJam((state) => state.peers);
  const jam = useJam((state) => state.state);
  const start = useJam((state) => state.start);
  const join = useJam((state) => state.join);
  const leave = useJam((state) => state.leave);
  const skip = useJam((state) => state.skip);
  const notify = useApp((state) => state.notify);

  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const current = usePlayer((state) => state.current);

  const [codeInput, setCodeInput] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const wanted = normalizeJamCode(code);

  // Opening a scanned link joins that jam once — leaving it afterwards must not
  // bounce the listener straight back in.
  const autoJoined = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    if (jamCode === wanted && role) {
      autoJoined.current = wanted;
      return;
    }
    if (autoJoined.current === wanted) return;
    autoJoined.current = wanted;
    join(wanted);
  }, [wanted, jamCode, role, join]);

  const shareUrl = useMemo(() => {
    if (!jamCode) return '';
    return `${window.location.origin}${import.meta.env.BASE_URL}jam/${jamCode}`;
  }, [jamCode]);

  useEffect(() => {
    if (!shareUrl) {
      setQr(null);
      return;
    }
    let alive = true;
    toDataURL(shareUrl, {
      margin: 1,
      width: 360,
      errorCorrectionLevel: 'M',
      color: { dark: '#07070a', light: '#f4f4f7' },
    })
      .then((url) => {
        if (alive) setQr(url);
      })
      .catch(() => {
        if (alive) setQr(null);
      });
    return () => {
      alive = false;
    };
  }, [shareUrl]);

  const copyLink = () => {
    if (!shareUrl) return;
    void navigator.clipboard?.writeText(shareUrl);
    setCopied(true);
    notify('Jam link copied');
    window.setTimeout(() => setCopied(false), 2000);
  };

  const liveQueue = role === 'host' ? queue : jam?.queue ?? [];
  const liveIndex = role === 'host' ? index : jam?.index ?? -1;
  const liveTrack = role === 'host' ? current : liveQueue[liveIndex] ?? null;

  return (
    <div className="space-y-7">
      <header>
        <Badge tone="violet">
          <QrCode className="h-3 w-3" /> Jam
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
          Everyone adds. One speaker plays.
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">
          Start a jam here and friends scan the code to join from their own phones. Their songs drop into your queue and
          play out of this device, so the room shares one set instead of three.
        </p>
      </header>

      {!role ? (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="relative overflow-hidden rounded-3xl border border-line card-grad p-5 sm:p-6">
            <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-violet/25 blur-3xl" />
            <h2 className="relative text-lg font-semibold">Host a jam</h2>
            <p className="relative mt-1 text-sm leading-relaxed text-fog">
              Your playback stays in charge. Guests get a code and a queue, and everything they add plays here.
            </p>
            <button
              type="button"
              onClick={() => start()}
              className="relative mt-4 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink shadow-lg shadow-violet/25 transition hover:scale-[1.02]"
            >
              <QrCode className="h-4 w-4" /> Start a jam
            </button>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              const value = normalizeJamCode(codeInput);
              if (value.length < 4) {
                notify('Enter the six-character code from the host.');
                return;
              }
              join(value);
            }}
            className="rounded-3xl border border-line bg-surface/60 p-5 sm:p-6"
          >
            <h2 className="text-lg font-semibold">Join a jam</h2>
            <p className="mt-1 text-sm leading-relaxed text-fog">
              Scan the host&apos;s QR code, or type the code they show you.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                value={codeInput}
                onChange={(event) => setCodeInput(normalizeJamCode(event.target.value))}
                placeholder="ABC123"
                aria-label="Jam code"
                maxLength={8}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                className="h-10 w-full min-w-0 flex-1 rounded-xl border border-line bg-ink px-3 font-mono text-sm uppercase tracking-[0.2em] outline-none focus:border-violet/50"
              />
              <button
                type="submit"
                className="h-10 shrink-0 rounded-xl bg-chalk px-4 text-sm font-semibold text-ink transition hover:scale-[1.02]"
              >
                Join
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <section className="grid gap-4 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
            <div className="rounded-3xl border border-line bg-surface/60 p-4">
              {role === 'host' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-fog">Scan to join</p>
                    <Badge tone={status === 'live' ? 'mint' : 'muted'}>{statusLabel(status)}</Badge>
                  </div>
                  <div className="mt-3 overflow-hidden rounded-2xl bg-chalk p-3">
                    {qr ? (
                      <img
                        src={qr}
                        alt={`QR code to join jam ${jamCode ?? ''}`}
                        className="mx-auto block w-full max-w-[200px] sm:max-w-[240px]"
                      />
                    ) : (
                      <div className="grid aspect-square place-items-center rounded-xl bg-ink/5 text-xs text-ink/60">
                        Building the code…
                      </div>
                    )}
                  </div>
                  <p className="mt-3 break-all text-center font-mono text-xl font-bold tracking-[0.22em] text-chalk sm:text-2xl sm:tracking-[0.3em]">
                    {jamCode}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={copyLink}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-xs text-fog transition hover:text-chalk"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-mint" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Copy link'}
                    </button>
                    <button
                      type="button"
                      onClick={leave}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-xs text-fog transition hover:border-pink/40 hover:text-pink"
                    >
                      <X className="h-3.5 w-3.5" /> End
                    </button>
                  </div>
                  <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-fog">
                    <Users className="h-3.5 w-3.5" /> {peers} listening with you
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold uppercase tracking-wider text-fog">You are in</p>
                  <p className="mt-2 text-lg font-semibold">{hostName || 'the host'}&apos;s jam</p>
                  <p className="mt-1 font-mono text-sm tracking-[0.2em] text-fog">{jamCode}</p>
                  <Badge tone={status === 'live' ? 'mint' : 'muted'}>{statusLabel(status)}</Badge>
                  <p className="mt-3 text-[11px] leading-relaxed text-fog">
                    Audio plays on {hostName || 'the host'}&apos;s device. Add songs with the ••• menu or by swiping a
                    row to the right.
                  </p>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={skip}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-xs text-fog transition hover:text-chalk"
                    >
                      <SkipForward className="h-3.5 w-3.5" /> Skip
                    </button>
                    <button
                      type="button"
                      onClick={leave}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-xs text-fog transition hover:border-pink/40 hover:text-pink"
                    >
                      <X className="h-3.5 w-3.5" /> Leave
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="min-w-0 space-y-4">
              <div className="rounded-3xl border border-line bg-surface/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-fog">Playing now</p>
                {liveTrack ? (
                  <div className="mt-3 flex items-center gap-3">
                    <Cover src={liveTrack.art} alt={liveTrack.title} className="h-14 w-14" rounded="rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-mint">{liveTrack.title}</p>
                      <p className="truncate text-sm text-fog">{liveTrack.artist}</p>
                    </div>
                    <Badge tone={role === 'host' ? 'mint' : 'muted'}>
                      {role === 'host' ? 'This device' : 'Host device'}
                    </Badge>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-fog">
                    {role === 'guest'
                      ? 'Waiting for the host to start a song.'
                      : 'Nothing playing yet — start something and guests will see it here.'}
                  </p>
                )}
                {role === 'host' && jam?.queue.length ? (
                  <p className="mt-3 text-[11px] text-fog">Guests see this queue live and can add to it.</p>
                ) : null}
              </div>

              <div className="rounded-3xl border border-line bg-surface/60 p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-fog">Up next</p>
                  <Link to="/search" className="shrink-0 text-[11px] text-violet hover:underline">
                    Add songs
                  </Link>
                </div>
                <div className="max-h-[min(60dvh,520px)] overflow-y-auto overscroll-contain">
                  <JamQueue queue={liveQueue} index={liveIndex} />
                </div>
              </div>
            </div>
          </section>

          <p className="text-[11px] leading-relaxed text-fog/70">
            Jam rooms carry a queue and a display name through a public relay — nothing else about you leaves the device,
            and the code expires as soon as everyone closes the app.
          </p>
        </>
      )}

      {!role && wanted ? (
        <Empty
          title="Joining the jam"
          message="Hold on — connecting to the host."
          action={<span className="text-xs text-fog">{statusLabel(status)}</span>}
        />
      ) : null}
    </div>
  );
}
