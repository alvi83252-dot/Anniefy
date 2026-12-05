import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, Mic2, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { clonedVoice, clearClonedVoice, setClonedVoice, type ClonedVoice } from '../lib/speech';
import { cloningAvailable, createVoiceClone, deleteVoiceClone } from '../lib/clone';
import { prepareVoiceSample, type VoiceSample } from '../lib/voiceSample';
import { useApp } from '../store/app';

const ACCEPT = 'audio/*,video/mp4,video/quicktime,video/webm,.mp4,.m4a,.mp3,.wav,.webm,.ogg';
/** The name the DJ wears unless the listener types another. */
const DEFAULT_NAME = 'Anemari';
const CATALOG = 'https://www.assemblyai.com/dashboard/text-to-speech/voices';

function fileNameFor(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'dj-voice'}-sample.wav`;
}

/**
 * The whole "borrow my friend's voice" flow, built around AssemblyAI because
 * that is where the clone is made: their API speaks a cloned voice but creates
 * none, so the app does the part it can do better — cutting a clean, short,
 * one-speaker clip out of whatever file the listener has — and then names the
 * clone that AssemblyAI made.
 *
 *   upload → clean on device → download the clip → create the clone in the
 *   AssemblyAI voice catalog → paste its slug here → the DJ speaks in it.
 *
 * Nothing is uploaded by Anniefy at all on this path, so it works on GitHub
 * Pages and in the Android app, and the only credential involved is the
 * AssemblyAI key above.
 */
export function VoiceStudio() {
  const notify = useApp((state) => state.notify);
  const [cloned, setCloned] = useState<ClonedVoice | null>(() => clonedVoice());
  const [available, setAvailable] = useState<boolean | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sample, setSample] = useState<VoiceSample | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [name, setName] = useState(DEFAULT_NAME);
  const [slug, setSlug] = useState('');
  const [attestation, setAttestation] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const downloadName = useMemo(() => fileNameFor(name), [name]);

  useEffect(() => {
    let alive = true;
    void cloningAvailable().then((ok) => {
      if (alive) setAvailable(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen);
    setSample(null);
    setDone(null);
    setError(null);
    setBusy(true);
    try {
      const prepared = await prepareVoiceSample(chosen, setStep);
      setSample(prepared);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That file could not be prepared.');
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const download = () => {
    if (!sample) return;
    const url = URL.createObjectURL(sample.wav);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadName;
    document.body.append(link);
    link.click();
    link.remove();
    // Give the browser a moment to start the save before the bytes go away.
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const save = () => {
    const problem = setClonedVoice(slug, name, 'assemblyai');
    if (problem) {
      setError(problem);
      return;
    }
    setCloned(clonedVoice());
    setSlug('');
    setError(null);
    setDone(`${name.trim() || DEFAULT_NAME} is the DJ's voice now. It speaks every line in it — no other step needed.`);
    notify('The DJ has a new voice');
  };

  const remove = async () => {
    if (!cloned) return;
    setBusy(true);
    if (cloned.provider === 'elevenlabs') await deleteVoiceClone(cloned.id);
    clearClonedVoice();
    setCloned(null);
    setDone('Removed here. The DJ is back on an AssemblyAI library voice.');
    notify('Cloned voice removed');
    setBusy(false);
  };

  const canSave = slug.trim().length > 0 && consent && attestation.trim().length >= 3;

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
              : 'An AssemblyAI voice from your voice catalog, spoken by your AssemblyAI key. Every DJ line uses it.'}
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
          {cloned.provider === 'assemblyai' ? (
            <p className="mt-2 text-[11px] leading-relaxed text-fog/80">
              Removing it here only forgets it on this device. The clone itself lives in your AssemblyAI voice
              catalog — delete it there too if the speaker withdraws permission, and it stops working.
            </p>
          ) : null}
        </div>
      ) : null}

      <p className="mt-3 text-xs leading-relaxed text-fog">
        Upload a video or audio file of the person whose voice you want — an MP4, MP3, M4A or WAV. The audio is
        extracted, trimmed to the clearest stretch and cleaned of background noise on this device, then you save it
        as a short WAV that AssemblyAI turns into a clone.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(event) => void onFile(event.target.files?.[0])}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-line px-4 text-sm transition hover:border-violet/40 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {sample ? 'Pick another file' : 'Upload their recording'}
        </button>
        {step ? <span className="text-xs text-fog">{step}…</span> : null}
        {file && !step ? (
          <span className="min-w-0 truncate text-xs text-fog/80">
            {file.name} · {Math.round(file.size / 1024)} KB
          </span>
        ) : null}
      </div>

      {sample ? (
        <div className="mt-3 rounded-xl border border-line bg-ink/60 p-3">
          <p className="text-xs leading-relaxed text-mint/90">{sample.note}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={download}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-chalk px-4 text-xs font-semibold text-ink"
            >
              <Download className="h-3.5 w-3.5" /> Download the clean clip
            </button>
            <span className="text-[11px] text-fog/80">
              {Math.round(sample.seconds)} s · mono WAV · {downloadName}
            </span>
          </div>
          <ol className="mt-3 space-y-1 text-[11px] leading-relaxed text-fog">
            <li>
              1. Open AssemblyAI’s{' '}
              <a
                href={CATALOG}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-mint hover:underline"
              >
                voice catalog <ExternalLink className="h-3 w-3" />
              </a>{' '}
              and choose <span className="text-chalk">Create voice clone</span>.
            </li>
            <li>2. Upload the clip you just downloaded — one speaker, 10–30 seconds, same language as the voice.</li>
            <li>3. Confirm the speaker consented (accept the biometric-data terms in the dashboard once).</li>
            <li>4. Copy the slug or ID it gives the voice — for example anemari — and paste it below.</li>
          </ol>
        </div>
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
          <span className="mb-1 block text-xs font-medium text-fog">AssemblyAI slug or voice ID</span>
          <input
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value);
              setError(null);
            }}
            autoComplete="off"
            placeholder="e.g. anemari"
            className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-fog">Who gave permission?</span>
          <input
            value={attestation}
            onChange={(event) => setAttestation(event.target.value)}
            autoComplete="off"
            placeholder="e.g. Anemari, my friend — for my own DJ only"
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
          The speaker has explicitly allowed this recording to be cloned and used as Anniefy’s DJ voice. I will remove
          the clone in AssemblyAI if they change their mind.
        </span>
      </label>

      <button
        type="button"
        disabled={!canSave}
        onClick={save}
        className="mt-3 inline-flex items-center gap-2 rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink disabled:opacity-40"
      >
        <ShieldCheck className="h-4 w-4" /> Use this voice
      </button>
      <p className="mt-2 text-[11px] leading-relaxed text-fog/80">
        Anniefy uploads nothing here: you paste only the slug, and the lines are voiced by your AssemblyAI key.
        Cloned voices belong to the account that made them, are limited to its data zone, and expire 60 days after
        their consent unless you renew it in the catalog.
      </p>

      {error ? <p className="mt-3 text-xs leading-relaxed text-pink">{error}</p> : null}
      {done ? <p className="mt-3 text-xs leading-relaxed text-mint/90">{done}</p> : null}

      {available ? (
        <details className="mt-4 rounded-xl border border-line bg-ink/40 p-3">
          <summary className="cursor-pointer text-xs font-medium text-fog">
            Or let the app make the clone itself (ElevenLabs)
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-fog">
            Only useful if this deployment has an <code className="text-mint">ELEVENLABS_API_KEY</code> and a paid
            plan. It sends the cleaned clip to ElevenLabs once and keeps the returned voice id; the AssemblyAI path
            above needs no server and no second account.
          </p>
          <button
            type="button"
            disabled={!sample || !canSave || busy}
            onClick={() => {
              if (!sample) return;
              setBusy(true);
              setError(null);
              void createVoiceClone({ sample, name, attestation, consent })
                .then((result) => {
                  const problem = setClonedVoice(result.voiceId, result.name, 'elevenlabs');
                  if (problem) throw new Error(problem);
                  setCloned(clonedVoice());
                  setSlug('');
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
