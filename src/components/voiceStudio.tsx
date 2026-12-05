import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, Mic2, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import {
  clonedVoice,
  clearClonedVoice,
  hasVoiceKey,
  setClonedVoice,
  type ClonedVoice,
} from '../lib/speech';
import {
  cloningAvailable,
  createAssemblyVoice,
  createVoiceClone,
  deleteAssemblyVoice,
  deleteVoiceClone,
  listOwnedVoices,
  type OwnedVoice,
} from '../lib/clone';
import { mergeVoiceSamples, prepareVoiceSample, type VoiceSample } from '../lib/voiceSample';
import { useApp } from '../store/app';

const ACCEPT = 'audio/*,video/mp4,video/quicktime,video/webm,.mp4,.m4a,.mp3,.wav,.webm,.ogg';
/** The name the DJ wears unless the listener types another. */
const DEFAULT_NAME = 'Anne';
const MAX_CLIPS = 4;
/** Set once a voice from the account has been adopted or removed here. */
const ADOPTED = 'anniefy.voice.adopt.v1';
const CATALOG = 'https://www.assemblyai.com/dashboard/text-to-speech/voices';
const LANGUAGES = ['english', 'spanish', 'german', 'french', 'italian', 'portuguese'];

function fileNameFor(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'dj-voice'}-sample.wav`;
}

/**
 * The whole "borrow my friend's voice" flow. AssemblyAI does the cloning from
 * this browser with the key saved above, so there is no dashboard step and no
 * server of ours holding the recording:
 *
 *   one or two recordings → cleaned and joined on device → consent recorded →
 *   POST /v1/voices (create) → POST /v1/voices/{id}/pairings (make it speakable)
 *   → the DJ speaks every line in that voice.
 *
 * For accounts without a key (or a deployment whose function holds one), the
 * dashboard route stays available below: download the cleaned clip, clone it in
 * the voice catalog, paste the slug.
 */
export function VoiceStudio() {
  const notify = useApp((state) => state.notify);
  const [cloned, setCloned] = useState<ClonedVoice | null>(() => clonedVoice());
  const [available, setAvailable] = useState<boolean | null>(null);
  const [samples, setSamples] = useState<VoiceSample[]>([]);
  const [step, setStep] = useState<string | null>(null);
  const [name, setName] = useState(DEFAULT_NAME);
  const [language, setLanguage] = useState('english');
  const [slug, setSlug] = useState('');
  const [attestation, setAttestation] = useState('');
  const [consent, setConsent] = useState(false);
  const [owned, setOwned] = useState<OwnedVoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Read on every render: the key is saved just above, on the same page.
  const keyReady = hasVoiceKey();

  useEffect(() => {
    let alive = true;
    void cloningAvailable().then((ok) => {
      if (alive) setAvailable(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  // A clone made in the dashboard is the voice the listener already imported,
  // so it is listed here and, when the account holds just one and none has been
  // chosen on this device yet, it becomes the DJ's voice without a further press.
  useEffect(() => {
    if (!keyReady) return;
    let alive = true;
    void listOwnedVoices().then((voices) => {
      if (!alive) return;
      setOwned(voices);
      if (cloned || voices.length === 0) return;
      try {
        if (localStorage.getItem(ADOPTED) === '1') return;
      } catch {
        /* Private mode: adopt on every visit. */
      }
      const only = voices.length === 1 ? voices[0] : null;
      if (!only) return;
      if (setClonedVoice(only.id, only.name, 'assemblyai')) return;
      try {
        localStorage.setItem(ADOPTED, '1');
      } catch {
        /* Nothing to remember. */
      }
      setCloned(clonedVoice());
      setDone(`${only.name} from your AssemblyAI account is the DJ's voice now.`);
    });
    return () => {
      alive = false;
    };
  }, [keyReady, cloned]);

  const adopt = (voice: OwnedVoice) => {
    const problem = setClonedVoice(voice.id, voice.name, 'assemblyai');
    if (problem) {
      setError(problem);
      return;
    }
    try {
      localStorage.setItem(ADOPTED, '1');
    } catch {
      /* Nothing to remember. */
    }
    setCloned(clonedVoice());
    setError(null);
    setDone(`${voice.name} is the DJ's voice now.`);
    notify('The DJ has a new voice');
  };

  const onFiles = async (chosen: FileList | null) => {
    const files = Array.from(chosen ?? []);
    if (files.length === 0) return;
    setDone(null);
    setError(null);
    setBusy(true);
    try {
      const prepared: VoiceSample[] = [];
      for (const file of files) {
        setStep(`${file.name}: ${''}`);
        const sample = await prepareVoiceSample(file, (text) => setStep(`${file.name}: ${text}`));
        prepared.push(sample);
      }
      setSamples((current) => [...current, ...prepared].slice(0, MAX_CLIPS));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That file could not be prepared.');
    } finally {
      setBusy(false);
      setStep(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const create = async () => {
    if (samples.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setStep(samples.length > 1 ? 'Joining the recordings' : 'Sending the recording');
      const sample = await mergeVoiceSamples(samples);
      const voice = await createAssemblyVoice({ sample, name, language, attestation, consent });
      const problem = setClonedVoice(voice.id, name.trim() || DEFAULT_NAME, 'assemblyai');
      if (problem) throw new Error(problem);
      setCloned(clonedVoice());
      setSamples([]);
      setSlug('');
      setDone(`${name.trim() || DEFAULT_NAME} is the DJ's voice now — every line it says is spoken in it.`);
      notify('The DJ has a new voice');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The clone could not be made.');
    } finally {
      setStep(null);
      setBusy(false);
    }
  };

  const downloadClip = async () => {
    if (samples.length === 0) return;
    const sample = await mergeVoiceSamples(samples);
    const url = URL.createObjectURL(sample.wav);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileNameFor(name);
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const remove = async () => {
    if (!cloned) return;
    setBusy(true);
    let deleted = false;
    if (cloned.provider === 'assemblyai') deleted = await deleteAssemblyVoice(cloned.id);
    else deleted = await deleteVoiceClone(cloned.id);
    clearClonedVoice();
    try {
      localStorage.setItem(ADOPTED, '1');
    } catch {
      /* Nothing to remember. */
    }
    setCloned(null);
    setDone(
      deleted
        ? 'Removed, and deleted from your AssemblyAI account. The DJ is back on a library voice.'
        : 'Removed here. The DJ is back on a library voice.',
    );
    notify('Cloned voice removed');
    setBusy(false);
  };

  const canCreate = samples.length > 0 && consent && attestation.trim().length >= 3 && keyReady && !busy;
  const canName = slug.trim().length > 0 && consent && attestation.trim().length >= 3;
  const seconds = samples.reduce((sum, sample) => sum + sample.seconds, 0);

  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Mic2 className="h-4 w-4 text-violet" /> Your friend’s voice
      </p>

      {cloned ? (
        <div className="mt-3 rounded-xl border border-mint/30 bg-mint/5 p-3">
          <p className="flex items-center gap-2 text-sm text-mint">
            <CheckCircle2 className="h-4 w-4" /> {cloned.name}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-fog">
            {cloned.provider === 'elevenlabs'
              ? 'An ElevenLabs clone, spoken through this app’s server function.'
              : 'A clone in your AssemblyAI account, spoken with your AssemblyAI key. Every DJ line uses it.'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-fog hover:text-pink disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />} Remove voice
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-fog/80">
            Removing it deletes the voice from your AssemblyAI account too, so a withdrawn permission really takes it
            away. The DJ falls back to a library voice.
          </p>
        </div>
      ) : null}

      {owned.length > 0 ? (
        <div className="mt-3 rounded-xl border border-line bg-ink/60 p-3">
          <p className="text-xs font-medium text-fog">Cloned voices in your AssemblyAI account</p>
          <ul className="mt-2 space-y-1.5">
            {owned.map((voice) => (
              <li key={voice.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px]">{voice.name}</span>
                  <span className="block truncate text-[11px] text-fog">
                    {voice.language}
                    {voice.ready ? ' · ready' : ' · still preparing'}
                    {voice.expiresAt ? ` · consent until ${new Date(voice.expiresAt).toLocaleDateString()}` : ''}
                  </span>
                </span>
                {cloned?.id === voice.id ? (
                  <span className="text-[11px] text-mint">In use</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => adopt(voice)}
                    className="rounded-full border border-line px-3 py-1 text-[11px] text-fog hover:text-chalk"
                  >
                    Use this voice
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="mt-3 text-xs leading-relaxed text-fog">
        Upload a video or audio file of the person whose voice you want — an MP4, MP3, M4A or WAV. The audio is
        extracted, trimmed to the clearest stretch and cleaned of background noise on this device; two takes of the
        same person can be added together, which gives the clone more of their voice to learn.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(event) => void onFiles(event.target.files)}
        />
        <button
          type="button"
          disabled={busy || samples.length >= MAX_CLIPS}
          onClick={() => fileInput.current?.click()}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-line px-4 text-sm transition hover:border-violet/40 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {samples.length === 0 ? 'Upload a recording' : 'Add another recording'}
        </button>
        {step ? <span className="text-xs text-fog">{step}…</span> : null}
        {samples.length > 0 && !step ? (
          <span className="text-xs text-fog/80">
            {samples.length} clip{samples.length === 1 ? '' : 's'} · {Math.round(seconds)} s prepared
          </span>
        ) : null}
      </div>

      {samples.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {samples.map((sample, index) => (
            <li
              key={`${index}-${sample.seconds}`}
              className="flex items-start gap-2 rounded-xl border border-line bg-ink/60 px-3 py-2"
            >
              <span className="min-w-0 flex-1 text-[11px] leading-relaxed text-mint/90">{sample.note}</span>
              <button
                type="button"
                aria-label="Forget this recording"
                onClick={() => setSamples((current) => current.filter((_, at) => at !== index))}
                className="shrink-0 rounded-full p-1 text-fog/70 hover:text-pink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-fog">Voice name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            placeholder={DEFAULT_NAME}
            className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-fog">Language spoken in the recording</span>
          <select
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
          >
            {LANGUAGES.map((option) => (
              <option key={option} value={option}>
                {option[0].toUpperCase() + option.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-fog">Who gave permission?</span>
          <input
            value={attestation}
            onChange={(event) => setAttestation(event.target.value)}
            autoComplete="off"
            placeholder="e.g. Anne, my friend — for my own DJ only"
            className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
          />
        </label>
      </div>

      <label className="mt-3 flex gap-2 text-xs leading-relaxed text-fog">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-mint"
        />
        <span>
          The speaker has explicitly allowed this recording to be cloned and used as Anniefy’s DJ voice. I will delete
          the clone if they change their mind.
        </span>
      </label>

      <button
        type="button"
        disabled={!canCreate}
        onClick={() => void create()}
        className="mt-3 inline-flex items-center gap-2 rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink disabled:opacity-40"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Create the voice
      </button>
      <p className="mt-2 text-[11px] leading-relaxed text-fog/80">
        {keyReady ? (
          <>
            The cleaned clip goes to <code className="text-mint">tts.us.assemblyai.com</code> with your key, which is
            the only place it is sent. The clone belongs to your AssemblyAI account, works only in its data zone, and
            expires 60 days after consent unless renewed.
          </>
        ) : (
          <>
            Save your AssemblyAI key above first — the clone is made from this browser with it. Or use the dashboard
            route below, which needs no key here.
          </>
        )}
      </p>

      {error ? <p className="mt-3 text-xs leading-relaxed text-pink">{error}</p> : null}
      {done ? <p className="mt-3 text-xs leading-relaxed text-mint/90">{done}</p> : null}

      <details className="mt-4 rounded-xl border border-line bg-ink/40 p-3">
        <summary className="cursor-pointer text-xs font-medium text-fog">
          Without a key: clone it in AssemblyAI’s dashboard
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-fog">
          Download the cleaned clip, open AssemblyAI’s{' '}
          <a
            href={CATALOG}
            target="_blank"
            rel="noreferrer"
            className="text-mint hover:underline"
          >
            voice catalog
          </a>
          , choose <span className="text-chalk">Create voice clone</span>, upload the clip, confirm the speaker
          consented, and paste the slug it gives you.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={samples.length === 0}
            onClick={() => void downloadClip()}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-line px-4 text-xs text-fog hover:text-chalk disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" /> Download the clean clip
          </button>
          <span className="text-[11px] text-fog/70">{fileNameFor(name)}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-xs font-medium text-fog">Voice slug or ID</span>
            <input
              value={slug}
              onChange={(event) => {
                setSlug(event.target.value);
                setError(null);
              }}
              autoComplete="off"
              placeholder="e.g. anne"
              className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
            />
          </label>
          <button
            type="button"
            disabled={!canName}
            onClick={() => {
              const problem = setClonedVoice(slug, name, 'assemblyai');
              if (problem) {
                setError(problem);
                return;
              }
              setCloned(clonedVoice());
              setSlug('');
              setError(null);
              setDone(`${name.trim() || DEFAULT_NAME} is the DJ's voice now.`);
              notify('The DJ has a new voice');
            }}
            className="h-10 rounded-xl bg-chalk px-4 text-sm font-semibold text-ink disabled:opacity-40"
          >
            Use this voice
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-fog/70">
          A dashboard clone has to be paired with <code>assemblyai-tts-1</code> before it can speak; the catalog does
          that when it creates the voice.
        </p>
      </details>

      {available ? (
        <details className="mt-3 rounded-xl border border-line bg-ink/40 p-3">
          <summary className="cursor-pointer text-xs font-medium text-fog">
            Or make the clone with ElevenLabs (this deployment has a key)
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-fog">
            Sends the cleaned clip to ElevenLabs once and keeps the returned voice id. Not needed when your AssemblyAI
            key is saved above.
          </p>
          <button
            type="button"
            disabled={!canCreate || busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              void mergeVoiceSamples(samples)
                .then((sample) => createVoiceClone({ sample, name, attestation, consent }))
                .then((result) => {
                  const problem = setClonedVoice(result.voiceId, result.name, 'elevenlabs');
                  if (problem) throw new Error(problem);
                  setCloned(clonedVoice());
                  setSamples([]);
                  setDone(`${result.name} is saved. The DJ speaks in it.`);
                  notify('The DJ has a new voice');
                })
                .catch((problem: unknown) => {
                  setError(problem instanceof Error ? problem.message : 'The clone could not be created.');
                })
                .finally(() => setBusy(false));
            }}
            className="mt-3 inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs text-fog hover:text-chalk disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            Create it with ElevenLabs
          </button>
        </details>
      ) : null}
    </div>
  );
}
