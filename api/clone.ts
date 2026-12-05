/**
 * Vercel function that creates the DJ's cloned voice with ElevenLabs' Instant
 * Voice Cloning, so `ELEVENLABS_API_KEY` stays on the server.
 *
 * Voice cloning is biometric data: this function refuses to do anything without
 * an explicit consent flag and a named attestation from the person who will
 * hear the voice, and it keeps no copy of the recording. The sample is forwarded
 * once to ElevenLabs and the response — a voice id — is all that comes back.
 *
 * Upstream: POST https://api.elevenlabs.io/v1/voices/add (multipart: name,
 * content-type needs to be left to fetch so it can set the boundary), and
 * DELETE https://api.elevenlabs.io/v1/voices/{voice_id} to remove a clone.
 */

const VOICES = 'https://api.elevenlabs.io/v1/voices';
const DEFAULT_NAME = 'Anniefy DJ';
/** Base64, so about 3 MB of audio: far more than a 45-second WAV needs. */
const MAX_BASE64 = 4_000_000;
const VOICE_ID = /^[A-Za-z0-9]{8,40}$/;

interface HandlerRequest {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface HandlerResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: unknown) => void;
}

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600',
};

function sendJson(res: HandlerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

interface CloneBody {
  name?: string;
  /** The listener's own words that the speaker allowed this. */
  attestation?: string;
  consent?: boolean;
  /** data:audio/wav;base64,… */
  audio?: string;
}

function readBody(body: unknown): CloneBody {
  let value = body;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  return {
    name: typeof record.name === 'string' ? record.name : undefined,
    attestation: typeof record.attestation === 'string' ? record.attestation : undefined,
    consent: record.consent === true,
    audio: typeof record.audio === 'string' ? record.audio : undefined,
  };
}

function audioBytes(dataUrl: string): Buffer | null {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return null;
  const base64 = dataUrl.slice(comma + 1);
  if (base64.length === 0 || base64.length > MAX_BASE64) return null;
  try {
    const bytes = Buffer.from(base64, 'base64');
    return bytes.length > 44 ? bytes : null;
  } catch {
    return null;
  }
}

export default async function handler(req: HandlerRequest, res: HandlerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.end();
    return;
  }

  const key = process.env.ELEVENLABS_API_KEY?.trim();

  // The settings page asks whether cloning is available at all.
  if (req.method === 'GET' || req.method === 'HEAD') {
    sendJson(res, 200, { ok: true, configured: Boolean(key) });
    return;
  }

  if (!key) {
    sendJson(res, 501, {
      error: 'not_configured',
      hint: 'Set ELEVENLABS_API_KEY where the app is hosted. Cloning needs a paid ElevenLabs plan.',
    });
    return;
  }

  if (req.method === 'DELETE') {
    const raw = req.query?.voiceId;
    const voiceId = Array.isArray(raw) ? raw[0] : raw;
    if (!voiceId || !VOICE_ID.test(voiceId)) {
      sendJson(res, 400, { error: 'invalid_voice_id' });
      return;
    }
    const response = await fetch(`${VOICES}/${encodeURIComponent(voiceId)}`, {
      method: 'DELETE',
      headers: { 'xi-api-key': key },
    }).catch(() => null);
    if (!response) {
      sendJson(res, 502, { error: 'clone_unreachable' });
      return;
    }
    if (response.status === 404) {
      // Already gone is the outcome the caller wanted.
      sendJson(res, 200, { ok: true, deleted: false });
      return;
    }
    if (!response.ok) {
      sendJson(res, response.status === 401 ? 502 : response.status, {
        error: 'upstream_error',
        status: response.status,
        detail: (await response.text().catch(() => '')).slice(0, 300),
      });
      return;
    }
    sendJson(res, 200, { ok: true, deleted: true });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return;
  }

  const { name, attestation, consent, audio } = readBody(req.body);

  // Consent is not a checkbox we take on trust from the client alone: the
  // attestation text is required, and it is written into the clone's metadata
  // so the authorisation travels with the voice.
  if (consent !== true || (attestation?.trim().length ?? 0) < 3) {
    sendJson(res, 400, { error: 'consent_required' });
    return;
  }

  const bytes = audio ? audioBytes(audio) : null;
  if (!bytes) {
    sendJson(res, 413, { error: 'bad_audio', hint: 'Send a WAV as a data URL under 4 MB.' });
    return;
  }

  const label = name?.trim().slice(0, 60) || DEFAULT_NAME;
  const form = new FormData();
  form.append('name', label);
  form.append('files', new Blob([new Uint8Array(bytes)], { type: 'audio/wav' }), 'sample.wav');
  form.append('description', `Anniefy DJ voice. Consent: ${attestation?.trim().slice(0, 180)}`);
  // The sample is already cleaned on the device; a second pass would hurt it.
  form.append('remove_background_noise', 'false');

  try {
    const upstream = await fetch(`${VOICES}/add`, {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form,
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      sendJson(res, upstream.status === 401 ? 502 : upstream.status, {
        error: 'upstream_error',
        status: upstream.status,
        detail: detail.slice(0, 300),
      });
      return;
    }

    const payload = (await upstream.json()) as { voice_id?: string; requires_verification?: boolean };
    if (!payload.voice_id) {
      sendJson(res, 502, { error: 'no_voice_id' });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      voiceId: payload.voice_id,
      requiresVerification: Boolean(payload.requires_verification),
      name: label,
    });
  } catch {
    sendJson(res, 502, { error: 'clone_unreachable' });
  }
}
