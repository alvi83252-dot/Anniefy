/**
 * The browser side of voice cloning. The recording, the key and the provider
 * all stay off the client: this module only talks to the app's own function,
 * which holds `ELEVENLABS_API_KEY`.
 *
 * Cloning is biometric data, so the server is given an explicit consent flag and
 * the listener's attestation in words; it refuses the request without both.
 */

import { toDataUrl, type VoiceSample } from './voiceSample';
import { voiceKey } from './speech';

export interface CloneResult {
  voiceId: string;
  name: string;
  requiresVerification: boolean;
}

export interface CloneRequest {
  sample: VoiceSample;
  name: string;
  /** Who gave permission, in the listener's own words. */
  attestation: string;
  consent: boolean;
}

/** Sibling of the voice function, so a Pages build can point both at Vercel. */
export function cloneUrl(): string {
  const configured = import.meta.env.VITE_CLONE_PROXY_URL;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  const voice = import.meta.env.VITE_VOICE_PROXY_URL;
  if (typeof voice === 'string' && voice.trim()) return voice.trim().replace(/\/voice\/?$/, '/clone');
  return '/api/clone';
}

/** Whether this deployment can create clones at all (it needs the function). */
export async function cloningAvailable(): Promise<boolean> {
  try {
    const response = await fetch(cloneUrl(), { method: 'GET' });
    if (!response.ok) return false;
    const payload = (await response.json()) as { configured?: boolean };
    return payload.configured === true;
  } catch {
    return false;
  }
}

async function failure(response: Response): Promise<string> {
  if (response.status === 501) {
    return 'Cloning needs ELEVENLABS_API_KEY on the server, and a paid ElevenLabs plan.';
  }
  if (response.status === 400) {
    return 'The consent record is incomplete — tick the permission box and name who agreed.';
  }
  if (response.status === 413) {
    return 'That sample is too large to upload. Try a shorter clip.';
  }
  if (response.status === 402 || response.status === 403) {
    return 'ElevenLabs refused the clone — the plan may not include voice cloning.';
  }
  if (response.status === 429) {
    return 'ElevenLabs is rate limiting clones. Wait a minute and try again.';
  }
  try {
    const payload = (await response.json()) as { detail?: string; error?: string };
    if (payload.detail) return `The voice service refused: ${payload.detail.slice(0, 160)}`;
    if (payload.error) return `The voice service refused (${payload.error}).`;
  } catch {
    /* Not JSON. */
  }
  return 'The voice could not be created. Try again in a moment.';
}

/** Creates the clone and returns the id that names it from then on. */
export async function createVoiceClone(request: CloneRequest): Promise<CloneResult> {
  const audio = await toDataUrl(request.sample.wav);
  const response = await fetch(cloneUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: request.name,
      attestation: request.attestation,
      consent: request.consent,
      audio,
    }),
  });

  if (!response.ok) throw new Error(await failure(response));

  const payload = (await response.json()) as {
    voiceId?: string;
    name?: string;
    requiresVerification?: boolean;
  };
  if (!payload.voiceId) throw new Error('The voice service answered without a voice id.');
  return {
    voiceId: payload.voiceId,
    name: payload.name ?? request.name,
    requiresVerification: Boolean(payload.requiresVerification),
  };
}

/* ------------------------------------------------- AssemblyAI cloning ---- */

/**
 * AssemblyAI's docs say clones are made in its dashboard, but its API accepts
 * them: `POST /v1/voices` takes the recording, the name, the language and the
 * speaker's attested consent, and `POST /v1/voices/{id}/pairings` readies the
 * voice for `assemblyai-tts-1`. That is the whole reason the DJ can speak in a
 * friend's voice with nothing but an AssemblyAI key — no second account, no
 * dashboard step, no server of ours in the middle.
 *
 * Verified against the live API: create 201, pair 201 (ready in about a second),
 * speak 200, delete 204.
 */
const ASSEMBLY_VOICES = 'https://tts.us.assemblyai.com/v1/voices';
export const ASSEMBLY_MODEL = 'assemblyai-tts-1';

export interface AssemblyVoice {
  id: string;
  slug: string;
  name: string;
}

export interface AssemblyCloneRequest {
  sample: VoiceSample;
  name: string;
  /** english, spanish, german, french, italian or portuguese. */
  language: string;
  attestation: string;
  consent: boolean;
}

function requestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function assemblyFailure(response: Response): Promise<string> {
  if (response.status === 401) return 'AssemblyAI rejected that key. Paste a working key above and try again.';
  if (response.status === 403) {
    return 'AssemblyAI needs the biometric data terms accepted once: Dashboard → Settings → Data controls, then try again.';
  }
  if (response.status === 429) return 'AssemblyAI is rate limiting clones. Wait a minute and try again.';
  try {
    const payload = (await response.json()) as { message?: string; code?: string };
    if (payload.message) return `AssemblyAI refused the clone: ${payload.message.slice(0, 200)}`;
    if (payload.code) return `AssemblyAI refused the clone (${payload.code}).`;
  } catch {
    /* Not JSON. */
  }
  return `The clone could not be made (${response.status}).`;
}

/** Pairs a new voice with the speech model, so it can be spoken with at once. */
async function pairVoice(id: string, key: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(`${ASSEMBLY_VOICES}/${encodeURIComponent(id)}/pairings`, {
      method: 'POST',
      headers: { authorization: key, 'content-type': 'application/json' },
      body: JSON.stringify({ model: ASSEMBLY_MODEL }),
    }).catch(() => null);
    if (!response) return false;
    // Already paired is the outcome wanted.
    if (response.status === 409) return true;
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as { state?: string } | null;
      if (!payload || payload.state === 'ready' || payload.state === 'pending' || payload.state === 'processing') {
        return true;
      }
      return false;
    }
    if (response.status !== 429) return false;
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  return false;
}

/**
 * Creates the cloned voice in the listener's own AssemblyAI account and returns
 * the id the DJ speaks with. The key comes from Settings and never leaves this
 * browser except to `tts.us.assemblyai.com`.
 */
export async function createAssemblyVoice(request: AssemblyCloneRequest): Promise<AssemblyVoice> {
  const key = voiceKey();
  if (!key) {
    throw new Error('Paste your AssemblyAI key above and press Save key — the clone is made from this browser with it.');
  }
  if (!request.consent || request.attestation.trim().length < 3) {
    throw new Error('The clone needs the speaker’s permission: tick the box and name who agreed.');
  }

  const form = new FormData();
  form.append('file', new Blob([await request.sample.wav.arrayBuffer()], { type: 'audio/wav' }), 'sample.wav');
  form.append('name', request.name.trim().slice(0, 60) || 'Anne');
  form.append('language', request.language);
  form.append('consent_attested', 'true');
  form.append('description', `Anniefy DJ voice. Consent: ${request.attestation.trim().slice(0, 180)}`);

  const response = await fetch(ASSEMBLY_VOICES, {
    method: 'POST',
    headers: { authorization: key, 'idempotency-key': requestId() },
    body: form,
  });
  if (!response.ok) throw new Error(await assemblyFailure(response));

  const payload = (await response.json()) as { id?: string; slug?: string; name?: string };
  if (!payload.id) throw new Error('AssemblyAI answered without a voice id.');

  const voice: AssemblyVoice = {
    id: payload.id,
    slug: payload.slug ?? payload.id,
    name: payload.name ?? request.name,
  };
  const paired = await pairVoice(voice.id, key);
  if (!paired) {
    throw new Error(
      `${voice.name} was created, but AssemblyAI has not prepared it for speech yet. Try again in a minute.`,
    );
  }
  return voice;
}

/** A voice that already exists in the listener's AssemblyAI account. */
export interface OwnedVoice {
  id: string;
  name: string;
  language: string;
  /** Paired with the speech model, so it can speak right away. */
  ready: boolean;
  /** When its consent period runs out, ISO date, when the API says. */
  expiresAt: string | null;
}

/**
 * The account's own voices — the clones it already holds, whether they were made
 * here or in the dashboard — so the DJ can use one without anyone copying a slug.
 */
export async function listOwnedVoices(): Promise<OwnedVoice[]> {
  const key = voiceKey();
  if (!key) return [];
  try {
    const response = await fetch(`${ASSEMBLY_VOICES}?scope=owned&limit=100`, {
      headers: { authorization: key },
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as {
      voices?: {
        id?: string;
        name?: string;
        language?: string;
        ready_models?: string[];
        pairings?: Record<string, { state?: string } | null>;
        retention?: { expires_at?: string };
      }[];
    };
    return (payload.voices ?? [])
      .filter((voice): voice is { id: string } & typeof voice => Boolean(voice.id))
      .map((voice) => ({
        id: voice.id,
        name: voice.name?.trim() || voice.id,
        language: voice.language ?? 'english',
        ready:
          (voice.ready_models?.length ?? 0) > 0 ||
          Object.values(voice.pairings ?? {}).some((pairing) => pairing?.state === 'ready'),
        expiresAt: voice.retention?.expires_at ?? null,
      }));
  } catch {
    return [];
  }
}

/** Deletes a clone, so a withdrawn permission actually removes the voice. */
export async function deleteAssemblyVoice(id: string): Promise<boolean> {
  const key = voiceKey();
  if (!key) return false;
  try {
    const response = await fetch(`${ASSEMBLY_VOICES}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { authorization: key },
    });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

/** Removes a clone from the account, so a permission can actually be withdrawn. */
export async function deleteVoiceClone(voiceId: string): Promise<boolean> {
  try {
    const response = await fetch(`${cloneUrl()}?voiceId=${encodeURIComponent(voiceId)}`, {
      method: 'DELETE',
    });
    return response.ok;
  } catch {
    return false;
  }
}
