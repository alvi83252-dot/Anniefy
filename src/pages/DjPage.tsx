import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Heart,
  History,
  ListMusic,
  Loader2,
  Mic2,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { cn } from '../lib/cn';
import {
  buildSetQuestion,
  buildSources,
  defaultSourceId,
  djSearch,
  type AnnouncementPrefs,
  type DjFrequency,
  type DjSource,
} from '../lib/dj';
import {
  clonedVoice,
  djVoices,
  hasVoiceKey,
  localVoices,
  speechAvailable,
  voiceReady,
  type DjVoice,
} from '../lib/speech';
import { topArtist, topGenres } from '../lib/recommend';
import { fmtTime } from '../lib/format';
import { useApp } from '../store/app';
import { useDj } from '../store/dj';
import { usePlayer } from '../store/player';
import { Badge, Cover, Empty } from '../components/ui';

const FREQUENCIES: { id: DjFrequency; label: string; hint: string }[] = [
  { id: 'quiet', label: 'Quiet', hint: 'One intro in three' },
  { id: 'balanced', label: 'Balanced', hint: 'Every song, plus now and then' },
  { id: 'chatty', label: 'Chatty', hint: 'Always on the microphone' },
];

const ANNOUNCEMENTS: { key: keyof AnnouncementPrefs; label: string }[] = [
  { key: 'welcome', label: 'Welcome' },
  { key: 'intros', label: 'Song intros' },
  { key: 'playlists', label: 'Playlist intros' },
  { key: 'recommendations', label: 'Recommendations' },
  { key: 'updates', label: 'Music updates' },
];

function SourceIcon({ source }: { source: DjSource }) {
  if (source.id === 'liked') return <Heart className="h-3.5 w-3.5 text-pink" />;
  if (source.id === 'recent') return <History className="h-3.5 w-3.5 text-mint" />;
  if (source.id === 'mix') return <Sparkles className="h-3.5 w-3.5 text-violet" />;
  return <ListMusic className="h-3.5 w-3.5 text-fog" />;
}

export function DjPage() {
  const lib = useApp((state) => state.lib);
  const notify = useApp((state) => state.notify);
  const sources = useMemo(() => buildSources(lib), [lib]);
  const [choice, setChoice] = useState(() => defaultSourceId(sources));

  const enabled = useDj((state) => state.enabled);
  const speaking = useDj((state) => state.speaking);
  const activeSourceId = useDj((state) => state.sourceId);
  const activeSourceLabel = useDj((state) => state.sourceLabel);
  const preparing = useDj((state) => state.preparing);
  const history = useDj((state) => state.history);
  const voiceOn = useDj((state) => state.voiceOn);
  const voiceUri = useDj((state) => state.voiceUri);
  const start = useDj((state) => state.start);
  const stop = useDj((state) => state.stop);
  const skipLine = useDj((state) => state.skipLine);
  const setVoiceOn = useDj((state) => state.setVoiceOn);
  const setVoiceUri = useDj((state) => state.setVoiceUri);
  const startTracks = useDj((state) => state.startTracks);
  const frequency = useDj((state) => state.frequency);
  const speechVolume = useDj((state) => state.speechVolume);
  const announce = useDj((state) => state.announce);
  const lastLine = useDj((state) => state.lastLine);
  const setFrequency = useDj((state) => state.setFrequency);
  const setSpeechVolume = useDj((state) => state.setSpeechVolume);
  const setAnnounce = useDj((state) => state.setAnnounce);
  const replay = useDj((state) => state.replay);
  const cloned = clonedVoice();

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);

  const playAnything = async (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (!value || searching) return;
    setSearching(true);
    try {
      const { tracks, label } = await djSearch(value);
      if (tracks.length === 0) {
        notify(`Nothing that can play here matches “${value}”. Try an artist, a song, or a mood like “chill”.`);
        return;
      }
      startTracks(tracks, label);
    } catch {
      notify('Could not reach the catalogue — try again in a moment.');
    } finally {
      setSearching(false);
    }
  };

  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const current = usePlayer((state) => state.current);
  const playing = usePlayer((state) => state.playing);

  const [voices, setVoices] = useState<DjVoice[]>(() => localVoices());
  const [neural, setNeural] = useState(() => hasVoiceKey());
  const canSpeak = voiceReady();

  // A clone saved in Settings is listed by the DJ load below; keep a saved
  // choice selectable even when this engine cannot offer it right now.
  const options = useMemo<DjVoice[]>(() => {
    if (!voiceUri || voices.some((voice) => voice.id === voiceUri)) return voices;
    return [{ id: voiceUri, label: voiceUri.replace(/^aa:/, '') }, ...voices];
  }, [voices, voiceUri]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void djVoices().then((list) => {
        if (!alive) return;
        setVoices(list);
        setNeural(list.length > localVoices().length);
      });
    };
    load();
    if (!speechAvailable()) {
      return () => {
        alive = false;
      };
    }
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => {
      alive = false;
      window.speechSynthesis.removeEventListener('voiceschanged', load);
    };
  }, []);

  // A shared playlist has no local tracks, so the source list can change after
  // the page mounts. Keep the selection pointing at something real.
  useEffect(() => {
    if (sources.length === 0) return;
    if (!sources.some((source) => source.id === choice)) setChoice(defaultSourceId(sources));
  }, [sources, choice]);

  if (sources.length === 0) {
    return (
      <Empty
        title="The DJ needs a set"
        message="Play a song or add a playlist first — the DJ builds its set from music you can actually stream here."
        action={
          <Link to="/discover" className="rounded-full bg-chalk px-5 py-2.5 text-sm font-semibold text-ink">
            Find music
          </Link>
        }
      />
    );
  }

  const chosen = sources.find((source) => source.id === choice) ?? sources[0];
  const sameSet = enabled && activeSourceId === chosen.id;
  const upNext = queue.slice(index + 1, index + 7);
  const artist = topArtist(lib);
  const genres = topGenres(lib, 2);

  return (
    <div className="space-y-8">
      <header>
        <Badge tone="violet">
          <Mic2 className="h-3 w-3" /> Anniefy DJ
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
          Radio that knows your queue.
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">
          The DJ builds a set from what you play and save — or from anything you name below — then talks you through it:
          who is up next, what year it is from, whether it is one you saved. The line comes first and the record starts
          when he stops, so the music is never played underneath the voice.
        </p>
      </header>

      <section className="relative overflow-hidden rounded-3xl border border-line card-grad p-5 sm:p-7">
        <div className="pointer-events-none absolute -left-20 -top-24 h-56 w-56 rounded-full bg-violet/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-0 h-56 w-56 rounded-full bg-mint/15 blur-3xl" />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center">
          <div className="flex items-center justify-center lg:justify-start">
            <div className="relative grid h-28 w-28 place-items-center">
              <span
                className={cn(
                  'absolute inset-0 rounded-full bg-gradient-to-br from-violet/50 via-pink/40 to-mint/40 blur-xl transition',
                  speaking && 'animate-pulse',
                )}
                aria-hidden
              />
              {enabled ? (
                <span className="absolute inset-2 animate-ping rounded-full border border-violet/30" aria-hidden />
              ) : null}
              <span
                className={cn(
                  'relative grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-violet via-pink to-mint text-ink shadow-xl shadow-violet/30 transition',
                  enabled && 'scale-105',
                )}
                aria-hidden
              >
                <Mic2 className="h-8 w-8" />
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {enabled ? <Badge tone="mint">On air</Badge> : <Badge>Off air</Badge>}
              <Badge>{enabled ? activeSourceLabel : chosen.label}</Badge>
              {enabled && speaking ? <Badge tone="violet">Speaking</Badge> : null}
              {preparing ? <Badge tone="violet">{preparing}</Badge> : null}
            </div>
            <p className="mt-3 text-sm leading-relaxed text-fog">
              {enabled
                ? playing
                  ? `Working through ${activeSourceLabel}. Skip a line any time — the music keeps going.`
                  : `Paused with ${activeSourceLabel} loaded. Press play and the DJ carries on.`
                : `Ready with ${chosen.label}. ${chosen.detail}.`}
            </p>

            {!enabled && chosen.imported ? (
              <p className="mt-3 rounded-xl border border-violet/25 bg-violet/5 px-3 py-2 text-[13px] italic leading-relaxed text-chalk">
                “{buildSetQuestion({ sourceLabel: chosen.label, count: chosen.tracks.length })}”
              </p>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {!enabled && chosen.imported ? (
                <>
                  <button
                    type="button"
                    disabled={Boolean(preparing)}
                    onClick={() => start(chosen.id, 'order')}
                    className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink shadow-lg shadow-violet/25 transition hover:scale-[1.02] disabled:opacity-50"
                  >
                    <ListMusic className="h-4 w-4" /> Play it in order
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(preparing)}
                    onClick={() => start(chosen.id, 'mix')}
                    className="inline-flex items-center gap-2 rounded-full border border-line px-5 py-2.5 text-sm font-semibold text-chalk transition hover:border-violet/40 disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4" /> Mix it with my taste
                  </button>
                </>
              ) : (
              <button
                type="button"
                disabled={Boolean(preparing)}
                onClick={() => {
                  if (enabled && sameSet) stop();
                  else start(chosen.id);
                }}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition',
                  enabled && sameSet
                    ? 'border border-line text-chalk hover:border-pink/40 hover:text-pink'
                    : 'bg-gradient-to-r from-violet via-pink to-mint text-ink shadow-lg shadow-violet/25 hover:scale-[1.02]',
                )}
              >
                {enabled && sameSet ? <Square className="h-4 w-4" /> : <Mic2 className="h-4 w-4" />}
                {!enabled ? 'Start the DJ' : sameSet ? 'Stop the DJ' : `Switch to ${chosen.label}`}
              </button>
              )}
              {enabled ? (
                <button
                  type="button"
                  onClick={skipLine}
                  className="rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:text-chalk"
                >
                  Skip this line
                </button>
              ) : null}
            </div>
          </div>

          <div className="w-full space-y-2 lg:w-64">
            <button
              type="button"
              onClick={() => setVoiceOn(!voiceOn)}
              aria-pressed={voiceOn}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-ink/50 px-3 py-2 text-left text-sm transition hover:border-violet/40"
            >
              <span className="flex items-center gap-2">
                {voiceOn ? <Volume2 className="h-4 w-4 text-mint" /> : <VolumeX className="h-4 w-4 text-fog" />}
                {voiceOn ? 'Voice on' : 'Captions only'}
              </span>
              <span
                className={cn(
                  'relative h-5 w-9 shrink-0 rounded-full transition',
                  voiceOn ? 'bg-mint' : 'bg-raised',
                )}
                aria-hidden
              >
                <span
                  className={cn(
                    'absolute top-0.5 h-4 w-4 rounded-full bg-ink transition-all',
                    voiceOn ? 'left-[1.15rem]' : 'left-0.5',
                  )}
                />
              </span>
            </button>

            <label className="block">
              <span className="mb-1 block text-[11px] uppercase tracking-wider text-fog">DJ voice</span>
              <select
                value={voiceUri ?? ''}
                onChange={(event) => setVoiceUri(event.target.value || null)}
                disabled={!canSpeak || voices.length === 0}
                className="h-9 w-full rounded-xl border border-line bg-ink px-2 text-xs outline-none focus:border-violet/50 disabled:opacity-50"
              >
                <option value="">Automatic</option>
                {options.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label}
                  </option>
                ))}
              </select>
            </label>

            {cloned ? (
              <p className="text-[11px] leading-relaxed text-mint/80">
                Voice: {cloned.name} — cloned from your recording and spoken by AssemblyAI.
              </p>
            ) : neural ? (
              <p className="text-[11px] leading-relaxed text-mint/80">
                Neural voice on — lines are voiced by AssemblyAI.
              </p>
            ) : canSpeak ? (
              <p className="text-[11px] leading-relaxed text-fog/80">
                Add a voice key in{' '}
                <Link to="/settings" className="text-mint hover:underline">
                  Settings
                </Link>{' '}
                — or set ASSEMBLYAI_API_KEY where the app is hosted — for a human-sounding DJ.
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-fog/80">
                This device has no speech engine, so the DJ shows its lines as captions and keeps the music going.
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-line bg-surface/50 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight sm:text-xl">How the DJ sounds</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-fog">
              How often the host talks, how loud it sits over the music, and which announcements you want. Saved on
              this device.
            </p>
          </div>
          <button
            type="button"
            disabled={!lastLine}
            onClick={replay}
            className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:text-chalk disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" /> Replay last line
          </button>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-fog">Speaking frequency</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {FREQUENCIES.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setFrequency(option.id)}
                  aria-pressed={frequency === option.id}
                  className={cn(
                    'rounded-xl border px-2 py-2 text-left transition',
                    frequency === option.id
                      ? 'border-violet/60 bg-violet/10'
                      : 'border-line hover:border-violet/30',
                  )}
                >
                  <span className="block text-sm font-medium">{option.label}</span>
                  <span className="mt-0.5 block text-[10px] leading-tight text-fog">{option.hint}</span>
                </button>
              ))}
            </div>

            <label className="mt-4 block">
              <span className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-fog">
                <span>Voice volume</span>
                <span className="tabular-nums text-chalk">{Math.round(speechVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={speechVolume}
                onChange={(event) => setSpeechVolume(Number(event.target.value))}
                className="mt-2 w-full accent-violet"
              />
            </label>
            <p className="mt-1 text-[11px] leading-relaxed text-fog/80">
              The music ducks to 18% under the voice and slides straight back afterwards.
            </p>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-fog">Announcements</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ANNOUNCEMENTS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setAnnounce(item.key, !announce[item.key])}
                  aria-pressed={announce[item.key]}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs transition',
                    announce[item.key]
                      ? 'border-mint/50 bg-mint/10 text-mint'
                      : 'border-line text-fog hover:text-chalk',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-fog/80">
              Speaking voice:{' '}
              {cloned
                ? cloned.name
                : neural
                  ? 'AssemblyAI library voice — change it up top'
                  : canSpeak
                    ? 'this device’s speech engine'
                    : 'captions only'}
              .{' '}
              <Link to="/settings" className="text-mint hover:underline">
                Set up a cloned voice
              </Link>
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-line bg-surface/50 p-4 sm:p-5">
        <h2 className="text-lg font-semibold tracking-tight sm:text-xl">Play anything</h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-fog">
          Not only your lists: name an artist, a song or a mood and the DJ digs through the catalogue for what can play
          here. It plays the actual recording, not a sped-up or remix upload, and widens a mood like “late night chill”
          into a set that works.
        </p>
        <form onSubmit={playAnything} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">Search the catalogue for the DJ</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fog" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="lo-fi, Burna Boy, late night jazz…"
              className="h-10 w-full rounded-xl border border-line bg-ink pl-9 pr-3 text-sm outline-none focus:border-violet/50"
            />
          </label>
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-chalk px-4 py-2 text-sm font-semibold text-ink transition hover:scale-[1.02] disabled:opacity-40"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic2 className="h-4 w-4" />}
            Start set
          </button>
        </form>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight sm:text-xl">Pick the set</h2>
            <p className="mt-1 text-sm text-fog">
              {artist ? `Leaning on ${artist.name}` : 'Start anywhere'}
              {genres.length > 0 ? ` · ${genres.join(' and ')} running through your history` : ''}
            </p>
          </div>
          <span className="shrink-0 text-xs text-fog">{sources.length} sets</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sources.map((source) => (
            <button
              key={source.id}
              type="button"
              onClick={() => setChoice(source.id)}
              aria-pressed={source.id === chosen.id}
              className={cn(
                'flex min-w-0 items-center gap-3 rounded-2xl border p-3 text-left transition',
                source.id === chosen.id
                  ? 'border-violet/60 bg-violet/10'
                  : 'border-line bg-surface/60 hover:border-violet/30',
              )}
            >
              <Cover src={source.cover} alt={source.label} className="h-12 w-12" rounded="rounded-xl" />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                  <SourceIcon source={source} />
                  <span className="truncate">{source.label}</span>
                  {enabled && activeSourceId === source.id ? (
                    <span className="ml-auto text-[10px] uppercase tracking-wider text-mint">On air</span>
                  ) : null}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-fog">{source.detail}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface/50 p-4">
          <h2 className="text-sm font-semibold">On air</h2>
          {history.length === 0 ? (
            <p className="mt-2 text-sm leading-relaxed text-fog">
              Nothing said yet. Start the DJ and it will open with the first song in the set.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {history.slice(0, 6).map((line) => (
                <li key={line.id} className="flex gap-3">
                  <span className="mt-0.5 w-9 shrink-0 text-[10px] tabular-nums text-fog/70">
                    {new Date(line.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] leading-relaxed text-chalk">{line.text}</p>
                    {line.track ? (
                      <p className="mt-0.5 truncate text-[11px] text-fog">
                        {line.track.title} · {line.track.artist}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-surface/50 p-4">
          <h2 className="text-sm font-semibold">In the set</h2>
          {current ? (
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-raised/60 p-2">
              <Cover src={current.art} alt={current.title} className="h-10 w-10" rounded="rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-mint">{current.title}</p>
                <p className="truncate text-xs text-fog">{current.artist}</p>
              </div>
              <span className="shrink-0 text-[10px] uppercase tracking-wider text-mint">Now</span>
            </div>
          ) : null}

          {upNext.length === 0 ? (
            <p className="mt-3 text-sm text-fog">
              {current ? 'The set ends with this one.' : 'Start the DJ to fill the set.'}
            </p>
          ) : (
            <ol className="mt-2 space-y-0.5">
              {upNext.map((track, position) => (
                <li key={`${track.id}-${position}`} className="flex items-center gap-3 rounded-lg px-1 py-1.5">
                  <span className="w-4 shrink-0 text-[11px] tabular-nums text-fog/70">{position + 1}</span>
                  <Cover src={track.art} alt={track.title} className="h-8 w-8" rounded="rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{track.title}</span>
                    <span className="block truncate text-[11px] text-fog">{track.artist}</span>
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-fog">
                    {track.durationMs ? fmtTime(track.durationMs) : '—'}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <p className="text-[11px] leading-relaxed text-fog/70">
        Every line is written on this device from the playlist, your history and the time of day. Without a voice key
        your browser or phone speaks it locally; with a key, that line of text alone is sent to the voice service —
        AssemblyAI, or your cloned voice — to be voiced.
        Nothing else about you is uploaded, and the DJ never queues a song that cannot play here.
      </p>
    </div>
  );
}
