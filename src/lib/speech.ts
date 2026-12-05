/**
 * The DJ's voice. AssemblyAI's text-to-speech API speaks the lines in a natural,
 * human-sounding voice; the device's own engine covers everything else.
 *
 * Two ways to reach AssemblyAI:
 *   - `/api/voice` — the Vercel function in `api/voice.ts`, which holds
 *     `ASSEMBLYAI_API_KEY` on the server so no key ever reaches the browser.
 *   - a key saved in Settings → DJ voice, which belongs to that browser only and
 *     is what the static build (GitHub Pages) and the Android app use.
 *
 * If neither answers, or a request fails, the same line is spoken locally, so
 * the music is never left ducked under silence.
 */

export interface SpeakOptions {
  voiceUri?: string | null;
  rate?: number;
  pitch?: number;
  onEnd?: (completed: boolean) => void;
}

export interface SpeechHandle {
  cancel: () => void;
}

/** A voice the DJ picker can offer, from either engine. */
export interface DjVoice {
  id: string;
  label: string;
}

const SILENT: SpeechHandle = { cancel: () => undefined };

const NEURAL_PREFIX = 'aa:';
const DEFAULT_NEURAL_VOICE = 'aai-kyla';
const ASSEMBLY_TTS = 'https://tts.us.assemblyai.com/v1/speech';
const VOICE_STORE = 'anniefy.voice.v1';

/* --------------------------------------------------------------- the key */

/**
 * Only a key typed into Settings is used: a key bundled into the app would be
 * public, and the server-side `ASSEMBLYAI_API_KEY` belongs in the function.
 */
export function voiceKey(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(VOICE_STORE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key?: unknown };
    if (typeof parsed.key === 'string' && parsed.key.trim()) return parsed.key.trim();
  } catch {
    /* Private mode or bad JSON: no stored key. */
  }
  return null;
}

export function hasVoiceKey(): boolean {
  return voiceKey() !== null;
}

export function setVoiceKey(key: string | null): void {
  try {
    if (!key || !key.trim()) localStorage.removeItem(VOICE_STORE);
    else localStorage.setItem(VOICE_STORE, JSON.stringify({ key: key.trim() }));
  } catch {
    /* Private mode: the key lasts for this visit only. */
  }
}

/* ------------------------------------------------------- local engine ---- */

export function speechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

/* -------------------------------------------------------- remote engine -- */

/** Where the voice function lives. Static hosts point this at the Vercel app. */
function proxyUrl(): string {
  const configured = import.meta.env.VITE_VOICE_PROXY_URL;
  return typeof configured === 'string' && configured.trim() ? configured.trim() : '/api/voice';
}

type ProxyState = 'unknown' | 'on' | 'off';
let proxyState: ProxyState = 'unknown';
let keyRejected = false;

/** True once a request to the function has succeeded, false once it 404s. */
export function proxyKnown(): boolean {
  return proxyState === 'on';
}

/** True when the DJ can actually say a line, whichever engine will do it. */
export function voiceReady(): boolean {
  return hasVoiceKey() || proxyState !== 'off' || speechAvailable();
}

/**
 * Asks the function whether it exists and has a key. Cached for the session:
 * the answer does not change while the page is open.
 */
export async function probeVoiceProxy(): Promise<boolean> {
  if (proxyState !== 'unknown') return proxyState === 'on';
  try {
    const response = await fetch(proxyUrl(), { method: 'GET' });
    if (!response.ok) {
      proxyState = 'off';
      return false;
    }
    const payload = (await response.json()) as { configured?: boolean };
    proxyState = payload.configured === false ? 'off' : 'on';
    return proxyState === 'on';
  } catch {
    proxyState = 'off';
    return false;
  }
}

/**
 * AssemblyAI's built-in English voices. A key is not needed to list them — they
 * are documented slugs — so the picker can show them before any request is made.
 */
export const NEURAL_VOICES: DjVoice[] = [
  { id: `${NEURAL_PREFIX}aai-kyla`, label: 'Kyla — bright American woman' },
  { id: `${NEURAL_PREFIX}aai-hailey`, label: 'Hailey — smooth American woman' },
  { id: `${NEURAL_PREFIX}aai-aaliyah`, label: 'Aaliyah — unhurried American woman' },
  { id: `${NEURAL_PREFIX}aai-sara`, label: 'Sara — soft-spoken American woman' },
  { id: `${NEURAL_PREFIX}aai-april`, label: 'April — brisk American woman' },
  { id: `${NEURAL_PREFIX}aai-yasmin`, label: 'Yasmin — authoritative British woman' },
  { id: `${NEURAL_PREFIX}aai-carrie`, label: 'Carrie — crisp British woman' },
  { id: `${NEURAL_PREFIX}aai-nancy`, label: 'Nancy — measured British woman' },
  { id: `${NEURAL_PREFIX}aai-ewald`, label: 'Ewald — steady American man' },
  { id: `${NEURAL_PREFIX}aai-gunnar`, label: 'Gunnar — older American man' },
  { id: `${NEURAL_PREFIX}aai-peter`, label: 'Peter — clear American man' },
  { id: `${NEURAL_PREFIX}aai-titus`, label: 'Titus — deep American man' },
  { id: `${NEURAL_PREFIX}aai-steven`, label: 'Steven — deep Australian man' },
  { id: `${NEURAL_PREFIX}aai-abdiel`, label: 'Abdiel — warm Scottish man' },
  { id: `${NEURAL_PREFIX}aai-troy`, label: 'Troy — Scottish man' },
];

/* ---------------------------------------------------- local voice picking - */

/**
 * A browser usually offers a dozen English voices and the default one is often
 * the most robotic of them. Neural/"Natural" voices read like a person, so they
 * are ranked first, everyday voices next, and novelty or eSpeak voices last.
 */
const NATURAL = /\b(natural|neural|premium|enhanced|siri)\b/i;
const FAMILIAR =
  /google|microsoft|samantha|ava|allison|serena|karen|moira|tessa|aria|jenny|sonia|libby|emma|nicky|joanna|daniel|matthew|oliver|amy|brian|guy|ryan|nathan/i;
const ROBOTIC =
  /espeak|compact|novelty|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|kathy|ralph|grandma|grandpa|rocko|shelley|sandy|flo|eddy|reed/i;

function scoreVoice(voice: SpeechSynthesisVoice): number {
  let score = 0;
  if (NATURAL.test(voice.name)) score += 12;
  if (FAMILIAR.test(voice.name)) score += 5;
  if (ROBOTIC.test(voice.name)) score -= 25;
  const lang = voice.lang.toLowerCase();
  if (lang === 'en-us' || lang === 'en-gb') score += 2;
  if (/\ben[-_]/.test(lang)) score += 1;
  return score;
}

function browserVoices(): SpeechSynthesisVoice[] {
  if (!speechAvailable()) return [];
  return [...window.speechSynthesis.getVoices()].sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

function chooseVoice(voiceUri: string | null | undefined): SpeechSynthesisVoice | null {
  if (!speechAvailable()) return null;
  const voices = browserVoices();
  if (voices.length === 0) return null;
  if (voiceUri) {
    const exact = voices.find((voice) => voice.voiceURI === voiceUri);
    if (exact) return exact;
  }
  const english = voices.filter((voice) => voice.lang.toLowerCase().startsWith('en'));
  const pool = english.length > 0 ? english : voices;
  return [...pool].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] ?? null;
}

/**
 * Speech engines read punctuation as pauses, so the written em dash becomes a
 * comma and the line lands with the timing a presenter would use.
 */
function spokenForm(text: string): string {
  return text
    .replace(/\s*[—–-]\s+/g, ', ')
    .replace(/\s*\/\s+/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* --------------------------------------------------------- voice listing - */

/** Browser voices, best first, as picker entries. */
export function localVoices(): DjVoice[] {
  return browserVoices()
    .filter((voice) => voice.lang.toLowerCase().startsWith('en'))
    .map((voice) => ({ id: voice.voiceURI, label: `${voice.name} (${voice.lang})` }));
}

/** Everything the DJ can speak with: device voices, then the neural ones. */
export async function djVoices(): Promise<DjVoice[]> {
  const local = localVoices();
  if (!hasVoiceKey() && !(await probeVoiceProxy())) return local;
  keyRejected = false;
  return [...NEURAL_VOICES, ...local];
}

/* ------------------------------------------------------ the local engine - */

function speakLocal(line: string, options: SpeakOptions): SpeechHandle {
  if (!speechAvailable()) return SILENT;

  const synth = window.speechSynthesis;
  synth.cancel();
  try {
    // Chrome can be left paused by a previous tab or a cancelled line.
    synth.resume();
  } catch {
    /* Older engines do not expose resume. */
  }

  const utterance = new SpeechSynthesisUtterance(line);
  const voice = chooseVoice(options.voiceUri);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = 'en-US';
  }
  // A slightly under-natural pace and a flat pitch keep it sounding like a
  // person talking, not a device reading a list.
  utterance.rate = options.rate ?? 0.97;
  utterance.pitch = options.pitch ?? 1;

  let finished = false;
  let watchdog = 0;

  const finish = (completed: boolean) => {
    if (finished) return;
    finished = true;
    window.clearTimeout(watchdog);
    options.onEnd?.(completed);
  };

  // Some Android WebViews never fire `end`, which would leave the music ducked.
  watchdog = window.setTimeout(() => finish(false), Math.max(4000, line.length * 120));

  utterance.onend = () => finish(true);
  utterance.onerror = () => finish(false);

  try {
    synth.speak(utterance);
  } catch {
    finish(false);
    return SILENT;
  }

  return {
    cancel: () => {
      synth.cancel();
      finish(false);
    },
  };
}

/* ----------------------------------------------------- the remote engine - */

function neuralVoiceId(voiceUri: string | null | undefined): string {
  if (voiceUri && voiceUri.startsWith(NEURAL_PREFIX)) {
    const id = voiceUri.slice(NEURAL_PREFIX.length).trim();
    if (id) return id;
  }
  return DEFAULT_NEURAL_VOICE;
}

function speakRemote(
  line: string,
  options: SpeakOptions,
  mode: 'proxy' | 'direct',
  key: string | null,
): SpeechHandle {
  const controller = new AbortController();
  const audio = new Audio();
  audio.preload = 'auto';

  const voiceId = neuralVoiceId(options.voiceUri);
  let finished = false;
  let objectUrl: string | null = null;
  let watchdog = 0;
  let local: SpeechHandle | null = null;

  const release = () => {
    window.clearTimeout(watchdog);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  const finish = (completed: boolean) => {
    if (finished) return;
    finished = true;
    release();
    options.onEnd?.(completed);
  };

  const fallBack = () => {
    if (finished) return;
    release();
    // No key, no quota or no network: keep the show going on the device voice.
    if (!speechAvailable()) {
      finish(false);
      return;
    }
    local = speakLocal(line, { ...options, onEnd: (completed) => finish(completed) });
  };

  // A stuck request must not leave the music quiet forever.
  watchdog = window.setTimeout(() => {
    controller.abort();
    fallBack();
  }, 9000 + line.length * 90);

  audio.onended = () => finish(true);
  audio.onerror = () => fallBack();

  const request: RequestInit =
    mode === 'direct'
      ? {
          method: 'POST',
          signal: controller.signal,
          headers: { authorization: key ?? '', 'content-type': 'application/json' },
          body: JSON.stringify({ text: line, voice_id: voiceId, encoding: 'mp3', stream: false }),
        }
      : {
          method: 'POST',
          signal: controller.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: line, voiceId }),
        };

  void (async () => {
    try {
      const response = await fetch(mode === 'direct' ? ASSEMBLY_TTS : proxyUrl(), request);
      if (!response.ok) {
        if (mode === 'proxy' && (response.status === 404 || response.status === 405 || response.status === 501)) {
          proxyState = 'off';
        }
        if (mode === 'direct' && response.status === 401) keyRejected = true;
        fallBack();
        return;
      }
      const blob = await response.blob();
      if (finished) return;
      if (mode === 'proxy') proxyState = 'on';
      objectUrl = URL.createObjectURL(blob);
      audio.src = objectUrl;
      // Audio is here: the next deadline is simply the line's own length.
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => finish(false), Math.max(6000, line.length * 260));
      await audio.play();
    } catch {
      fallBack();
    }
  })();

  return {
    cancel: () => {
      controller.abort();
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        /* Nothing was ever attached. */
      }
      local?.cancel();
      finish(false);
    },
  };
}

/* ------------------------------------------------------------- speaking - */

export function speak(text: string, options: SpeakOptions = {}): SpeechHandle {
  const line = spokenForm(text);
  if (!line) return SILENT;

  const key = voiceKey();
  if (key && !keyRejected) return speakRemote(line, options, 'direct', key);

  // The device voice is the cheapest, and the neural one is not known to be
  // reachable yet — try it once, then remember the answer.
  if (!key && proxyState !== 'off') return speakRemote(line, options, 'proxy', null);

  return speakLocal(line, options);
}
