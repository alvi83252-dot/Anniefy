import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mic2, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { clonedVoice, clearClonedVoice, setClonedVoice, type ClonedVoice } from '../lib/speech';
import { cloningAvailable, createVoiceClone, deleteVoiceClone } from '../lib/clone';
import { prepareVoiceSample, type VoiceSample } from '../lib/voiceSample';
import { useApp } from '../store/app';

const ACCEPT = 'audio/*,video/mp4,video/quicktime,video/webm,.mp4,.m4a,.mp3,.wav,.webm,.ogg';

/**
 * The whole "borrow my friend's voice" flow: pick a file, watch it being cleaned,
 * confirm permission, create the clone, and then let the DJ speak in it. The
 * recording is only uploaded at the last step, after the permission is given.
 */
export function VoiceStudio() {
  const notify = useApp((state) => state.notify);
  const [cloned, setCloned] = useState<ClonedVoice | null>(() => clonedVoice());
  const [available, setAvailable] = useState<boolean | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sample, setSample] = useState<VoiceSample | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [attestation, setAttestation] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void cloningAvailable().then((ok) => {
      if (alive) setAvailable(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const reset = () => {
    setFile(null);
    setSample(null);
    setStep(null);
    setError(null);
    setDone(null);
    if (fileInput.current) fileInput.current.value = '';
  };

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
      if (!name) {
        const base = chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setName(base.slice(0, 48) || 'My DJ voice');
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That file could not be prepared.');
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const create = async () => {
    if (!sample || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = await createVoiceClone({ sample, name, attestation, consent });
      const problem = setClonedVoice(result.voiceId, result.name, 'elevenlabs');
      if (problem) throw new Error(problem);
      setCloned(clonedVoice());
      reset();
      setDone(`${result.name} is saved. Choose it on the DJ page, or leave it — it is the DJ's voice now.`);
      notify('The DJ has a new voice');
      if (result.requiresVerification) {
        notify('ElevenLabs wants to verify this clone before it is used.');
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The clone could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!cloned) return;
    setBusy(true);
    if (cloned.provider === 'elevenlabs') await deleteVoiceClone(cloned.id);
    clearClonedVoice();
    setCloned(null);
    setDone('Removed. The DJ is back on a library voice.');
    notify('Cloned voice removed');
    setBusy(false);
  };

  const canCreate = Boolean(sample) && consent && attestation.trim().length >= 3 && !busy;

  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Mic2 className="h-4 w-4 text-violet" /> Your own voice
      </p>

      {cloned ? (
        <div className="mt-3 rounded-xl border border-mint/30 bg-mint/5 p-3">
          <p className="flex items-center gap-2 text-sm text-mint">
            <CheckCircle2 className="h-4 w-4" /> {cloned.name}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-fog">
            {cloned.provider === 'elevenlabs'
              ? 'Cloned with ElevenLabs and spoken through this app’s server function.'
              : 'An AssemblyAI voice from your voice catalog, spoken by the built-in voice key.'}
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
        </div>
      ) : null}

      <p className="mt-3 text-xs leading-relaxed text-fog">
        Upload a video or audio file of the person whose voice you want — an MP4, MP3, M4A or WAV. The audio is
        extracted, trimmed to the clearest stretch and cleaned of background noise on this device. Nothing is uploaded
        until you press <span className="text-chalk">Create the voice</span>.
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
          {sample ? 'Pick another file' : 'Upload a recording'}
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
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">Voice name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="off"
                className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">Who gave permission?</span>
              <input
                value={attestation}
                onChange={(event) => setAttestation(event.target.value)}
                autoComplete="off"
                placeholder="e.g. Sam, my friend — for my own DJ only"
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
              The speaker has explicitly allowed this recording to be cloned and used as Anniefy’s DJ voice. I will
              remove the clone if they change their mind.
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
            Only this cleaned sample is sent to ElevenLabs, which stores the voice under your account; Anniefy keeps
            just its voice id. Transcription is not part of the clone — the service learns the sound, not the words.
          </p>
        </div>
      ) : null}

      {available === false ? (
        <p className="mt-3 rounded-xl border border-line bg-ink/60 p-3 text-xs leading-relaxed text-fog">
          Cloning runs in the app’s server function, so it needs the Vercel deployment with{' '}
          <code className="text-mint">ELEVENLABS_API_KEY</code> set. On GitHub Pages there is no function — you can
          still name an AssemblyAI clone below.
        </p>
      ) : null}

      {error ? <p className="mt-3 text-xs leading-relaxed text-pink">{error}</p> : null}
      {done ? <p className="mt-3 text-xs leading-relaxed text-mint/90">{done}</p> : null}

      <details className="mt-4 rounded-xl border border-line bg-ink/40 p-3">
        <summary className="cursor-pointer text-xs font-medium text-fog">Already made a clone in AssemblyAI?</summary>
        <p className="mt-2 text-xs leading-relaxed text-fog">
          AssemblyAI clones are created in their{' '}
          <a
            href="https://www.assemblyai.com/dashboard/text-to-speech/voices"
            target="_blank"
            rel="noreferrer"
            className="text-mint hover:underline"
          >
            voice catalog
          </a>{' '}
          from 10–30 seconds of one person, after accepting the biometric data terms in Dashboard → Settings → Data
          controls. Paste the slug it gives you here.
        </p>
        <AssemblySlugForm
          onSaved={(voice) => {
            setCloned(voice);
            setDone('Saved. The DJ speaks in that voice.');
          }}
        />
      </details>
    </div>
  );
}

function AssemblySlugForm({ onSaved }: { onSaved: (voice: ClonedVoice | null) => void }) {
  const [slug, setSlug] = useState('');
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-medium text-fog">Voice slug</span>
          <input
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value);
              setNote(null);
            }}
            autoComplete="off"
            placeholder="e.g. my-voice"
            className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
          />
        </label>
        <button
          type="button"
          disabled={!slug.trim()}
          onClick={() => {
            const problem = setClonedVoice(slug.toLowerCase(), slug.toLowerCase(), 'assemblyai');
            if (problem) {
              setNote(problem);
              return;
            }
            setSlug('');
            setNote(null);
            onSaved(clonedVoice());
          }}
          className="h-10 rounded-xl bg-chalk px-4 text-sm font-semibold text-ink disabled:opacity-40"
        >
          Use this voice
        </button>
      </div>
      {note ? <p className="mt-2 text-xs text-pink">{note}</p> : null}
    </div>
  );
}
