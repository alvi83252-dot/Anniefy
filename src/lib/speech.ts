/**
 * Speech is the browser's own free engine (Web Speech API). No service, key or
 * network request is involved, and if the platform has no voice installed the
 * caller simply keeps the caption and plays on.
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

const SILENT: SpeechHandle = { cancel: () => undefined };

export function speechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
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

/** English voices only: the DJ's lines are written in English, best first. */
export function speechVoices(): SpeechSynthesisVoice[] {
  if (!speechAvailable()) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((voice) => voice.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

function chooseVoice(voiceUri: string | null | undefined): SpeechSynthesisVoice | null {
  if (!speechAvailable()) return null;
  const voices = window.speechSynthesis.getVoices();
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

export function speak(text: string, options: SpeakOptions = {}): SpeechHandle {
  const line = spokenForm(text);
  if (!line || !speechAvailable()) return SILENT;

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
