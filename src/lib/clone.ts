/**
 * The browser side of voice cloning. The recording, the key and the provider
 * all stay off the client: this module only talks to the app's own function,
 * which holds `ELEVENLABS_API_KEY`.
 *
 * Cloning is biometric data, so the server is given an explicit consent flag and
 * the listener's attestation in words; it refuses the request without both.
 */

import { toDataUrl, type VoiceSample } from './voiceSample';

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
