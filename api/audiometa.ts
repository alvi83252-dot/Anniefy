/**
 * Vercel function that puts Audiometa's catalogue behind the app.
 *
 * Audiometa is a metadata catalogue, not a streaming service: it answers with
 * BPM, key, ISRC, play counts, artwork and cross-platform links, but no audio.
 * Its key therefore stays on the server — a `VITE_` variable would ship it in
 * the public bundle for anyone to spend.
 *
 *   GET /api/audiometa?path=/search&q=tate%20mcrae&type=track&limit=12
 *   GET /api/audiometa?path=/tracks/amtrk_fTNhDjezRfBA81la
 *
 * Only two shapes are forwarded: a track search, and one record by id. Every
 * other path, and every parameter not in the allow-list below, is refused, so
 * this cannot be used as an open proxy for the key.
 */

const API = 'https://api.audiometa.io/v1';
const MAX_BODY_BYTES = 400_000;
const TIMEOUT_MS = 9_000;

const RECORD = /^\/(tracks\/amtrk|artists\/amart|albums\/amalb)_[A-Za-z0-9]{6,40}$/;
const TYPES = new Set(['track', 'artist', 'album']);
/** Audiometa's own limit is 100 requests a minute per key. */
const ALLOWED = new Set(['q', 'type', 'limit', 'offset']);

interface HandlerRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface HandlerResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: unknown) => void;
}

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600',
};

const CACHE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

function sendJson(res: HandlerResponse, status: number, body: unknown, cacheable = false): void {
  res.statusCode = status;
  for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', cacheable ? CACHE : 'no-store');
  res.end(JSON.stringify(body));
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Builds the upstream URL, or explains why the request is not allowed. */
function upstreamUrl(path: string, query: Record<string, string | string[] | undefined>): string | null {
  if (path === '/search') {
    const term = (first(query.q) ?? '').trim();
    if (!term || term.length > 120) return null;
    const type = first(query.type) ?? 'track';
    if (!TYPES.has(type)) return null;
    const limit = Math.min(50, Math.max(1, Number(first(query.limit)) || 12));
    const offset = Math.min(10_000, Math.max(0, Number(first(query.offset)) || 0));
    const params = new URLSearchParams({ q: term, type, limit: String(limit), offset: String(offset) });
    return `${API}/search?${params.toString()}`;
  }

  if (RECORD.test(path)) return `${API}${path}`;
  return null;
}

export default async function handler(req: HandlerRequest, res: HandlerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return;
  }

  const key = process.env.AUDIOMETA_API_KEY?.trim();
  if (!key) {
    sendJson(res, 501, {
      error: 'not_configured',
      hint: 'Set AUDIOMETA_API_KEY where the app is hosted. It has no VITE_ prefix because it must stay on the server.',
    });
    return;
  }

  const path = first(req.query?.path) ?? '/search';
  const url = upstreamUrl(path, req.query ?? {});
  if (!url) {
    sendJson(res, 400, { error: 'bad_request', hint: 'Allowed: /search with q, type, limit, offset; or /tracks|artists|albums by id.' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(url, {
      signal: controller.signal,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
    });

    if (!upstream.ok) {
      // The key is never echoed back, and neither is Audiometa's body.
      sendJson(res, upstream.status === 401 ? 502 : upstream.status, {
        error: upstream.status === 429 ? 'rate_limited' : 'upstream_error',
        status: upstream.status,
      });
      return;
    }

    const text = (await upstream.text()).slice(0, MAX_BODY_BYTES);
    res.statusCode = 200;
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', CACHE);
    res.end(text);
  } catch {
    sendJson(res, 502, { error: 'audiometa_unreachable' });
  } finally {
    clearTimeout(timer);
  }
}
