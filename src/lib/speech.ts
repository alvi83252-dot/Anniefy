/**
 * The DJ's voice. A natural, human-sounding voice comes from ElevenLabs when a
 * key is present: the key is kept in this browser (Settings → DJ voice) or
 * supplied at build time through VITE_ELEVENLABS_KEY. Without a key, or if a
 * request fails, the same line is spoken by the browser's own engine so the
 * music never sits ducked under silence.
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

const NEURAL_PREFIX = 'el:';
const DEFAULT_NEURAL_VOICE = 'JBFqnCBsd6RMkjVDRZzb';
const ELEVEN_API = 'https://api.elevenlabs.io/v1';
const VOICE_STORE = 'anniefy.voice.v1';

/* --------------------------------------------------------------- the key */

const BUILD_KEY: string | null = (() => {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  const value = meta.env?.VITE_ELEVENLABS_KEY;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
})();

/**
 * A key typed into Settings belongs to this browser only. Shipping one inside
 * the bundle would publish it to everyone who opens the site, so the stored key
 * always wins and the build-time key is only a development convenience.
 */
export function voiceKey(): string | null {
  if (typeof window === 'undefined') return BUILD_KEY;
  try {
    const raw = localStorage.getItem(VOICE_STORE);
    if (!raw) return BUILD_KEY;
    const parsed = JSON.parse(raw) as { key?: unknown };
    if (typeof parsed.key === 'string' && parsed.key.trim()) return parsed.key.trim();
  } catch {
    /* Private mode or bad JSON: fall back to the build key. */
  }
  return BUILD_KEY;
}

export function hasVoiceKey(): boolean {
  return voiceKey() !== null;
}

export function setVoiceKey(key: string | null): void {
  neuralCache = null;
  try {
    if (!key || !key.trim()) localStorage.removeItem(VOICE_STORE);
    else localStorage.setItem(VOICE_STORE, JSON.stringify({ key: key.trim() }));
  } catch {
    /* Private mode: the key lasts for this visit only. */
  }
}

/* ---------------------------------------------------------- local engine */

export function speechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

/** True when the DJ can actually say a line, whichever engine will do it. */
export function voiceReady(): boolean {
  return hasVoiceKey() || speechAvailable();
}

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

function englishVoices(): SpeechSynthesisVoice[] {
  return browserVoices().filter((voice) => voice.lang.toLowerCase().startsWith('en'));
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
    .replace(/\s*\/\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* --------------------------------------------------------- voice listing */

/** Browser voices, best first, as picker entries. */
export function localVoices(): DjVoice[] {
  return englishVoices().map((voice) => ({
    id: voice.voiceURI,
    label: `${voice.name} (${voice.lang})`,
  }));
}

let neuralCache: { key: string; voices: DjVoice[] } | null = null;

interface ElevenVoice {
  voice_id?: string;
  name?: string;
  labels?: Record<string, string>;
  fine_tuning?: { language?: string };
}

/** The account's ElevenLabs voices, or an empty list if the call fails. */
export async function neuralVoices(): Promise<DjVoice[]> {
  const key = voiceKey();
  if (!key) return [];
  if (neuralCache && neuralCache.key === key) return neuralCache.voices;

  try {
    const response = await fetch(`${ELEVEN_API}/voices`, { headers: { 'xi-api-key': key } });
    if (!response.ok) return [];
    const payload = (await response.json()) as { voices?: ElevenVoice[] };
    const voices = (payload.voices ?? [])
      .filter((voice) => typeof voice.voice_id === 'string' && voice.voice_id.length > 0)
      .map((voice) => {
        const accent = voice.labels?.accent ?? voice.labels?.language ?? voice.fine_tuning?.language;
        return {
          id: `${NEURAL_PREFIX}${voice.voice_id as string}`,
          label: `${voice.name ?? 'Voice'} — neural${accent ? ` · ${accent}` : ''}`,
        };
      });
    neuralCache = { key, voices };
    return voices;
  } catch {
    return [];
  }
}

/** Everything the DJ can speak with: local voices first, neural after. */
export async function djVoices(): Promise<DjVoice[]> {
  return [...localVoices(), ...(await neuralVoices())];
}

/* ------------------------------------------------------ the local engine */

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

/* ----------------------------------------------------- the neural engine */

function neuralVoiceId(voiceUri: string | null | undefined): string {
  if (voiceUri && voiceUri.startsWith(NEURAL_PREFIX)) {
    const id = voiceUri.slice(NEURAL_PREFIX.length).trim();
    if (id) return id;
  }
  return DEFAULT_NEURAL_VOICE;
}

function speakNeural(line: string, options: SpeakOptions, key: string, voiceId: string): SpeechHandle {
  const controller = new AbortController();
  const audio = new Audio();
  audio.preload = 'auto';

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
    // The key, the quota or the network let us down: keep the show going.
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

  void (async () => {
    try {
      const response = await fetch(
        `${ELEVEN_API}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: line,
            model_id: 'eleven_turbo_v2_5',
            voice_settings: { stability: 0.45, similarity_boost: 0.8, use_speaker_boost: true },
          }),
        },
      );
      if (!response.ok) {
        fallBack();
        return;
      }
      const blob = await response.blob();
      if (finished) return;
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

/* ------------------------------------------------------------- speaking */

export function speak(text: string, options: SpeakOptions = {}): SpeechHandle {
  const line = spokenForm(text);
  if (!line) return SILENT;

  const key = voiceKey();
  if (key) return speakNeural(line, options, key, neuralVoiceId(options.voiceUri));
  return speakLocal(line, options);
}
