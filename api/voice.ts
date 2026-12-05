/**
 * Vercel function that turns one DJ line into speech with AssemblyAI's
 * text-to-speech API, so the key (`ASSEMBLYAI_API_KEY`, a server-side
 * environment variable) never reaches the browser or the published bundle.
 *
 * The site also runs as a static build (GitHub Pages, the Android app), where
 * there are no functions: the client falls back to a key saved on the device,
 * then to the device's own speech engine.
 *
 * Upstream: POST https://tts.us.assemblyai.com/v1/speech with
 * `{"text", "voice_id", "encoding": "mp3", "stream": false}` answers audio/mpeg.
 * MP3 comes from `encoding`; `container` only accepts raw or wav.
 */

const ENDPOINT = 'https://tts.us.assemblyai.com/v1/speech';
const DEFAULT_VOICE = 'aai-kyla';
const MAX_CHARS = 1200;
const VOICE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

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

function readBody(body: unknown): { text?: string; voiceId?: string } {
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
  };
}

export default async function handler(req: HandlerRequest, res: HandlerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.end();
    return;
  }

  const key = process.env.ASSEMBLYAI_API_KEY?.trim();

  // The DJ page probes this to know whether a neural voice is on offer.
  if (req.method === 'GET' || req.method === 'HEAD') {
    sendJson(res, 200, { ok: true, configured: Boolean(key) });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return;
  }

  if (!key) {
    sendJson(res, 501, { error: 'not_configured' });
    return;
  }

  const { text, voiceId } = readBody(req.body);
  const line = text?.trim() ?? '';
  if (!line) {
    sendJson(res, 400, { error: 'empty_text' });
    return;
  }
  if (line.length > MAX_CHARS) {
    sendJson(res, 413, { error: 'text_too_long' });
    return;
  }
  const voice = voiceId && VOICE_PATTERN.test(voiceId) ? voiceId : DEFAULT_VOICE;

  try {
    const upstream = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { authorization: key, 'content-type': 'application/json' },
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

    res.statusCode = 200;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.setHeader('content-type', 'audio/mpeg');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-length', String(audio.length));
    res.end(audio);
  } catch {
    sendJson(res, 502, { error: 'voice_unreachable' });
  }
}
