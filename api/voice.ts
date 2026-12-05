/**
 * Vercel function that turns one DJ line into speech, so no key ever reaches the
 * browser or the published bundle.
 *
 * Two voices are offered, because they answer different questions:
 *   - `provider: "elevenlabs"` — the listener's own authorised clone
 *     (`ELEVENLABS_API_KEY`), spoken by `POST /v1/text-to-speech/{voice_id}`.
 *   - `provider: "assemblyai"` (the default) — the built-in library voices
 *     (`ASSEMBLYAI_API_KEY`), `POST https://tts.us.assemblyai.com/v1/speech`
 *     with `{"text", "voice_id", "encoding": "mp3", "stream": false}`.
 *     MP3 comes from `encoding`; `container` only accepts raw or wav.
 *
 * The site also runs as a static build (GitHub Pages, the Android app), where
 * there are no functions: the client falls back to a key saved on the device,
 * then to the device's own speech engine.
 */

const ASSEMBLY_ENDPOINT = 'https://tts.us.assemblyai.com/v1/speech';
const ELEVEN_ENDPOINT = 'https://api.elevenlabs.io/v1/text-to-speech';
const DEFAULT_VOICE = 'aai-kyla';
const MAX_CHARS = 1200;
const VOICE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const ELEVEN_ID = /^[A-Za-z0-9]{8,40}$/;

interface HandlerRequest {
  method?: string;
  body?: unknown;
}

interface HandlerResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: unknown) => void;
}

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-max-age': '600',
};

function sendJson(res: HandlerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

function sendAudio(res: HandlerResponse, audio: Buffer): void {
  res.statusCode = 200;
  for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
  res.setHeader('content-type', 'audio/mpeg');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-length', String(audio.length));
  res.end(audio);
}

function readBody(body: unknown): { text?: string; voiceId?: string; provider?: string } {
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
    text: typeof record.text === 'string' ? record.text : undefined,
    voiceId: typeof record.voiceId === 'string' ? record.voiceId : undefined,
    provider: typeof record.provider === 'string' ? record.provider : undefined,
  };
}

async function speakElevenLabs(
  res: HandlerResponse,
  key: string,
  text: string,
  voiceId: string,
): Promise<void> {
  if (!ELEVEN_ID.test(voiceId)) {
    sendJson(res, 400, { error: 'invalid_voice_id' });
    return;
  }

  const upstream = await fetch(
    `${ELEVEN_ENDPOINT}/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        // A radio host is warm rather than theatrical: enough similarity to be
        // recognisable, a little style so the delivery is not flat.
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.85,
          style: 0.3,
          use_speaker_boost: true,
        },
      }),
    },
  );

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    sendJson(res, upstream.status === 401 ? 502 : upstream.status, {
      error: 'upstream_error',
      status: upstream.status,
      detail: detail.slice(0, 300),
    });
    return;
  }

  const audio = Buffer.from(await upstream.arrayBuffer());
  if (audio.length === 0) {
    sendJson(res, 502, { error: 'no_audio' });
    return;
  }
  sendAudio(res, audio);
}

export default async function handler(req: HandlerRequest, res: HandlerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.end();
    return;
  }

  const assemblyKey = process.env.ASSEMBLYAI_API_KEY?.trim();
  const elevenKey = process.env.ELEVENLABS_API_KEY?.trim();

  // The DJ page probes this to know which voices are on offer.
  if (req.method === 'GET' || req.method === 'HEAD') {
    sendJson(res, 200, {
      ok: true,
      configured: Boolean(assemblyKey) || Boolean(elevenKey),
      assemblyai: Boolean(assemblyKey),
      cloning: Boolean(elevenKey),
    });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return;
  }

  const { text, voiceId, provider } = readBody(req.body);
  const line = text?.trim() ?? '';
  if (!line) {
    sendJson(res, 400, { error: 'empty_text' });
    return;
  }
  if (line.length > MAX_CHARS) {
    sendJson(res, 413, { error: 'text_too_long' });
    return;
  }

  try {
    if (provider === 'elevenlabs') {
      if (!elevenKey) {
        sendJson(res, 501, { error: 'not_configured', provider: 'elevenlabs' });
        return;
      }
      await speakElevenLabs(res, elevenKey, line, voiceId ?? '');
      return;
    }

    if (!assemblyKey) {
      sendJson(res, 501, { error: 'not_configured' });
      return;
    }

    const voice = voiceId && VOICE_PATTERN.test(voiceId) ? voiceId : DEFAULT_VOICE;
    const upstream = await fetch(ASSEMBLY_ENDPOINT, {
      method: 'POST',
      headers: { authorization: assemblyKey, 'content-type': 'application/json' },
      body: JSON.stringify({ text: line, voice_id: voice, encoding: 'mp3', stream: false }),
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

    const audio = Buffer.from(await upstream.arrayBuffer());
    if (audio.length === 0) {
      sendJson(res, 502, { error: 'no_audio' });
      return;
    }
    sendAudio(res, audio);
  } catch {
    sendJson(res, 502, { error: 'voice_unreachable' });
  }
}
