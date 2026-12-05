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

/** English voices only: the DJ's lines are written in English. */
export function speechVoices(): SpeechSynthesisVoice[] {
  if (!speechAvailable()) return [];
  return window.speechSynthesis.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith('en'));
}

const PREFERRED = /female|aria|samantha|zira|serena|karen|moira|tessa|google uk english/i;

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
  return pool.find((voice) => PREFERRED.test(voice.name)) ?? pool[0];
}

export function speak(text: string, options: SpeakOptions = {}): SpeechHandle {
  const line = text.trim();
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
  utterance.rate = options.rate ?? 1.02;
  utterance.pitch = options.pitch ?? 1;
  utterance.volume = 1;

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
