/**
 * Small HTTP layer shared by every music provider.
 *
 *  - a TTL cache so a search, a back-navigation and a re-render cost one request
 *  - in-flight de-duplication, so two components asking at once share a call
 *  - a per-host minimum gap, which keeps providers inside their rate limits
 *  - a timeout and a single retry that honours `Retry-After`
 *
 * Only public metadata endpoints are called. No provider secret ever lives here:
 * keys are public app ids supplied through the build environment.
 */

export interface JsonOptions {
  /** How long a successful response is reused. 0 disables caching. */
  ttlMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Minimum milliseconds between requests to the same host. */
  minGapMs?: number;
  retries?: number;
}

interface CacheEntry {
  at: number;
  value: unknown;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const hostNext = new Map<string, number>();

const DEFAULT_TTL = 5 * 60_000;
const DEFAULT_TIMEOUT = 12_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'unknown';
  }
}

/** Reserves the next free slot for a host and waits until it arrives. */
async function waitForHost(host: string, gapMs: number): Promise<void> {
  if (gapMs <= 0) return;
  const now = Date.now();
  const next = hostNext.get(host) ?? 0;
  const wait = Math.max(0, next - now);
  hostNext.set(host, Math.max(now, next) + gapMs);
  if (wait > 0) await sleep(wait);
}

export async function getJson<T>(url: string, options: JsonOptions = {}): Promise<T> {
  const ttl = options.ttlMs ?? DEFAULT_TTL;
  const hit = cache.get(url);
  if (ttl > 0 && hit && Date.now() - hit.at < ttl) return hit.value as T;

  const running = inflight.get(url);
  if (running) return running as Promise<T>;

  const run = (async () => {
    const host = hostOf(url);
    const retries = options.retries ?? 1;
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      await waitForHost(host, options.minGapMs ?? 0);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT);
      const forwardAbort = () => controller.abort();
      options.signal?.addEventListener('abort', forwardAbort, { once: true });

      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json', ...options.headers },
        });

        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`${host} is busy (${res.status})`);
          if (attempt < retries) {
            const retryAfter = Number(res.headers.get('retry-after'));
            const wait =
              Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(5000, retryAfter * 1000)
                : 400 * (attempt + 1);
            await sleep(wait);
            continue;
          }
          throw lastError;
        }

        if (!res.ok) throw new Error(`${host} responded ${res.status}`);
        const body = (await res.json()) as T;
        if (ttl > 0) cache.set(url, { at: Date.now(), value: body });
        return body;
      } catch (error) {
        lastError = error;
        if (options.signal?.aborted) throw error;
        if (attempt === retries) throw error;
        await sleep(400 * (attempt + 1));
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', forwardAbort);
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Request failed');
  })();

  inflight.set(url, run);
  try {
    return await run;
  } finally {
    inflight.delete(url);
  }
}

/** Runs `worker` over `items` with at most `limit` in flight at once. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export function clearHttpCache(): void {
  cache.clear();
  inflight.clear();
  hostNext.clear();
}
