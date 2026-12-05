import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setVoiceKey } from '../src/lib/speech';
import { createAssemblyVoice, deleteAssemblyVoice, listOwnedVoices } from '../src/lib/clone';

const store = new Map<string, string>();

function json(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const sample = {
  wav: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' }),
  seconds: 22,
  speechRatio: 0.8,
  peakDb: -1.5,
  note: 'test',
};

beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', globalThis as unknown as Window & typeof globalThis);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  });
});

describe('creating the clone at AssemblyAI', () => {
  it('sends the clip, the name and the attested consent, then pairs the voice', async () => {
    setVoiceKey('test-key');
    const calls: { url: string; init: RequestInit & { body?: unknown } }[] = [];
    const fetchMock = vi.fn(async (url: unknown, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/v1/voices')) return json(201, { id: 'voice-1', slug: 'anne-1', name: 'Anne' });
      return json(201, { state: 'ready', model: 'assemblyai-tts-1' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const voice = await createAssemblyVoice({
      sample,
      name: 'Anne',
      language: 'english',
      attestation: 'Anne, my friend',
      consent: true,
    });

    expect(voice).toEqual({ id: 'voice-1', slug: 'anne-1', name: 'Anne' });
    expect(calls).toHaveLength(2);

    const form = calls[0].init.body as FormData;
    expect(calls[0].init.method).toBe('POST');
    expect(form.get('name')).toBe('Anne');
    expect(form.get('language')).toBe('english');
    expect(form.get('consent_attested')).toBe('true');
    expect(String(form.get('description'))).toContain('Anne, my friend');
    expect(form.get('file')).toBeInstanceOf(Blob);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('test-key');
    expect((calls[0].init.headers as Record<string, string>)['idempotency-key']).toBeTruthy();

    expect(calls[1].url).toContain('/v1/voices/voice-1/pairings');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ model: 'assemblyai-tts-1' });
  });

  it('refuses to clone without a key', async () => {
    await expect(
      createAssemblyVoice({ sample, name: 'Anne', language: 'english', attestation: 'Anne', consent: true }),
    ).rejects.toThrow(/key/i);
  });

  it('refuses to clone without the speaker’s permission', async () => {
    setVoiceKey('test-key');
    await expect(
      createAssemblyVoice({ sample, name: 'Anne', language: 'english', attestation: '', consent: false }),
    ).rejects.toThrow(/permission/i);
  });

  it('explains the biometric terms when AssemblyAI asks for them', async () => {
    setVoiceKey('test-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(403, { code: 'biometric_terms_not_accepted', message: 'terms' })),
    );
    await expect(
      createAssemblyVoice({ sample, name: 'Anne', language: 'english', attestation: 'Anne', consent: true }),
    ).rejects.toThrow(/Data controls/i);
  });
});

describe('listing the account’s voices', () => {
  it('reports each clone’s name, language, readiness and consent expiry', async () => {
    setVoiceKey('test-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json(200, {
          voices: [
            {
              id: 'v1',
              name: 'Anne',
              language: 'english',
              ready_models: ['assemblyai-tts-1'],
              retention: { expires_at: '2027-02-03T22:13:57.619685Z' },
            },
            { id: 'v2', name: 'Other', language: 'spanish', pairings: { 'assemblyai-tts-1': { state: 'processing' } } },
          ],
        }),
      ),
    );

    expect(await listOwnedVoices()).toEqual([
      {
        id: 'v1',
        name: 'Anne',
        language: 'english',
        ready: true,
        expiresAt: '2027-02-03T22:13:57.619685Z',
      },
      { id: 'v2', name: 'Other', language: 'spanish', ready: false, expiresAt: null },
    ]);
  });

  it('returns nothing, quietly, without a key', async () => {
    expect(await listOwnedVoices()).toEqual([]);
  });
});

describe('deleting the clone', () => {
  it('deletes it from the account with the saved key', async () => {
    setVoiceKey('test-key');
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown, init: RequestInit = {}) => {
        calls.push(`${init.method} ${String(url)}`);
        return { ok: true, status: 204 } as unknown as Response;
      }),
    );
    expect(await deleteAssemblyVoice('voice-1')).toBe(true);
    expect(calls[0]).toBe('DELETE https://tts.us.assemblyai.com/v1/voices/voice-1');
  });

  it('does nothing without a key', async () => {
    expect(await deleteAssemblyVoice('voice-1')).toBe(false);
  });
});
