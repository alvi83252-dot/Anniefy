/**
 * Turns whatever the listener uploads — an MP4 shot on a phone, an MP3, a WAV —
 * into the one thing a cloning service wants: a short, clean, single-speaker
 * recording in a format it accepts.
 *
 * Everything here runs on the device. The file is decoded, filtered, trimmed,
 * gated and normalised in memory; nothing is uploaded until the listener presses
 * the button that creates the clone.
 *
 * The steps are ordinary audio engineering rather than magic:
 *   - decode: the browser's own decoder (MP4/AAC included); a file it will not
 *     decode is played into a recorder instead, which covers the rest.
 *   - clean: a high-pass at 90 Hz drops rumble and handling noise, a low-pass at
 *     7.8 kHz drops hiss above the voice, and a compressor evens out a speaker
 *     who leans away from the microphone.
 *   - trim: frames of 20 ms are measured and the longest stretch of actual
 *     speech is kept, so a video's intro music and outro do not become the voice.
 *   - gate: frames below the recording's own noise floor are pulled down, which
 *     removes the room between sentences.
 *   - level: the peak is set to −1.5 dBFS, so the service hears a consistent clip.
 */

/** What the cloning services take happily and keep enough detail in. */
const SAMPLE_RATE = 22050;
/**
 * AssemblyAI's catalog clones from ten to thirty seconds of one person and uses
 * at most thirty seconds of a longer file, so the clip kept is thirty.
 */
const TARGET_SECONDS = 30;
/** Below this there is not enough speech to clone from. */
const MIN_SECONDS = 8;
const MAX_UPLOAD = 160 * 1024 * 1024;
const FRAME_SECONDS = 0.02;

export interface VoiceSample {
  wav: Blob;
  /** Length of the kept clip, in seconds. */
  seconds: number;
  /** Share of the clip that is speech rather than room tone, 0–1. */
  speechRatio: number;
  /** Peak level in dBFS after normalisation. */
  peakDb: number;
  /** Plain-English summary of what was done, for the UI. */
  note: string;
}

export type SampleStep = 'read' | 'decode' | 'clean' | 'trim' | 'encode';

const STEP_TEXT: Record<SampleStep, string> = {
  read: 'Reading the file',
  decode: 'Extracting the audio',
  clean: 'Reducing background noise',
  trim: 'Finding the clearest speech',
  encode: 'Preparing the sample',
};

/** 16-bit PCM WAV from mono float samples. Kept pure so it can be tested. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };

  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Root-mean-square level of each frame, in sample order. */
export function frameLevels(samples: Float32Array, sampleRate: number, frameSeconds = FRAME_SECONDS): number[] {
  const size = Math.max(1, Math.round(sampleRate * frameSeconds));
  const levels: number[] = [];
  for (let start = 0; start + size <= samples.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i += 1) sum += samples[i] * samples[i];
    levels.push(Math.sqrt(sum / size));
  }
  return levels;
}

/** The quietest tenth of the recording: the room, not the speaker. */
export function noiseFloor(levels: readonly number[]): number {
  if (levels.length === 0) return 0;
  const sorted = [...levels].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.1)] ?? 0;
}

/**
 * The window with the most speech in it. Ties go to the earlier window, and the
 * window is then nudged forward to start on speech rather than in silence.
 */
export function pickWindow(
  levels: readonly number[],
  frameSeconds: number,
  targetSeconds: number,
  floor: number,
): { start: number; end: number } {
  const target = Math.max(1, Math.round(targetSeconds / frameSeconds));
  if (levels.length <= target) return { start: 0, end: levels.length };

  const threshold = Math.max(floor * 1.8, 0.0035);
  let bestStart = 0;
  let bestScore = -1;
  for (let start = 0; start + target <= levels.length; start += 1) {
    let speech = 0;
    for (let i = start; i < start + target; i += 1) if (levels[i] >= threshold) speech += 1;
    if (speech > bestScore) {
      bestScore = speech;
      bestStart = start;
    }
  }

  // Start on a voiced frame when that keeps at least 70% of the speech.
  let start = bestStart;
  const end = Math.min(levels.length, bestStart + target);
  for (let i = bestStart; i < Math.min(end, bestStart + Math.round(3 / frameSeconds)); i += 1) {
    if (levels[i] < threshold) continue;
    let speechFrom = 0;
    for (let j = i; j < end; j += 1) if (levels[j] >= threshold) speechFrom += 1;
    if (speechFrom >= bestScore * 0.7) {
      start = i;
      break;
    }
  }
  return { start, end };
}

/** Pulls the room down between phrases: fast to open, slow to close. */
function gateFrames(samples: Float32Array, sampleRate: number, floor: number): Float32Array {
  const size = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const gateFloor = Math.max(floor * 1.6, 0.002);
  const out = new Float32Array(samples.length);
  let gain = 1;

  for (let start = 0; start < samples.length; start += size) {
    const end = Math.min(samples.length, start + size);
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    const target = rms >= gateFloor ? 1 : 0.12;
    gain += (target - gain) * (target > gain ? 0.65 : 0.06);
    for (let i = start; i < end; i += 1) out[i] = samples[i] * gain;
  }
  return out;
}

function monoSamples(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) return Float32Array.from(buffer.getChannelData(0));
  const mixed = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) mixed[i] += data[i] / buffer.numberOfChannels;
  }
  return mixed;
}

async function decodeBuffer(bytes: ArrayBuffer, context: AudioContext): Promise<AudioBuffer> {
  // A copy: decodeAudioData detaches the buffer it is given.
  return context.decodeAudioData(bytes.slice(0));
}

/**
 * Some containers (a phone MP4, a WebM) do not decode directly in every
 * browser. Playing the file into a recorder always produces something the
 * decoder can read, at the cost of taking that many seconds in real time.
 */
async function captureFromMedia(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  const media = document.createElement('video');
  media.src = url;
  media.preload = 'auto';
  media.playsInline = true;
  // Quiet enough not to be heard, loud enough to stay in the captured stream.
  media.volume = 0.001;

  try {
    await new Promise<void>((resolve, reject) => {
      media.addEventListener('loadedmetadata', () => resolve(), { once: true });
      media.addEventListener('error', () => reject(new Error('unreadable')), { once: true });
    });

    const capture = (media as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream;
    const stream = capture?.call(media);
    if (!stream || stream.getAudioTracks().length === 0) throw new Error('no-audio');

    const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start();
    media.currentTime = 0;
    await media.play().catch(() => undefined);
    await new Promise((resolve) => window.setTimeout(resolve, TARGET_SECONDS * 1000));
    recorder.stop();
    media.pause();
    await stopped;
    if (chunks.length === 0) throw new Error('no-audio');
    return new Blob(chunks, { type: 'audio/webm' });
  } finally {
    URL.revokeObjectURL(url);
    media.removeAttribute('src');
  }
}

function describe(seconds: number, speechRatio: number): string {
  const length = `${Math.round(seconds)} s`;
  if (speechRatio >= 0.6) return `${length} of clear speech kept, background reduced, level matched.`;
  if (speechRatio >= 0.35) return `${length} kept — background reduced. A quieter room will clone better.`;
  return `${length} kept, but a lot of it is background. Record somewhere quieter for a closer voice.`;
}

/**
 * Full pipeline. Throws with a sentence a listener can act on when the file
 * cannot be read or holds too little speech.
 */
export async function prepareVoiceSample(
  file: File,
  onStep?: (step: string) => void,
): Promise<VoiceSample> {
  if (file.size > MAX_UPLOAD) {
    throw new Error('That file is over 160 MB. Trim it to a minute or two first.');
  }

  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  let decoded: AudioBuffer;

  try {
    onStep?.(STEP_TEXT.read);
    let bytes = await file.arrayBuffer();
    onStep?.(STEP_TEXT.decode);

    try {
      decoded = await decodeBuffer(bytes, context);
    } catch {
      // Let the browser's media stack demux what the decoder would not.
      const captured = await captureFromMedia(file);
      bytes = await captured.arrayBuffer();
      decoded = await decodeBuffer(bytes, context);
    }
  } catch {
    void context.close();
    throw new Error(
      'This browser could not read the audio in that file. Try an MP3 or WAV, or an MP4 with a normal stereo track.',
    );
  }

  try {
    const mono = monoSamples(decoded);
    if (mono.length < SAMPLE_RATE * MIN_SECONDS) {
      throw new Error(`That clip is only ${Math.round(mono.length / SAMPLE_RATE)} s — send at least ${MIN_SECONDS} s.`);
    }

    onStep?.(STEP_TEXT.clean);
    // A filtered copy through an offline graph: no playback, no real-time wait.
    const offline = new OfflineAudioContext(1, mono.length, SAMPLE_RATE);
    const source = offline.createBufferSource();
    const monoBuffer = offline.createBuffer(1, mono.length, SAMPLE_RATE);
    monoBuffer.getChannelData(0).set(mono);
    source.buffer = monoBuffer;

    const highPass = offline.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 90;
    highPass.Q.value = 0.7;

    const lowPass = offline.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.value = 7800;
    lowPass.Q.value = 0.7;

    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 20;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.25;

    source.connect(highPass).connect(lowPass).connect(compressor).connect(offline.destination);
    source.start();
    const filtered = monoSamples(await offline.startRendering());

    onStep?.(STEP_TEXT.trim);
    const levels = frameLevels(filtered, SAMPLE_RATE);
    const floor = noiseFloor(levels);
    const { start, end } = pickWindow(levels, FRAME_SECONDS, TARGET_SECONDS, floor);
    const from = Math.max(0, Math.floor(start * FRAME_SECONDS * SAMPLE_RATE));
    const to = Math.min(filtered.length, Math.ceil(end * FRAME_SECONDS * SAMPLE_RATE));
    const clip = filtered.slice(from, to);

    const gated = gateFrames(clip, SAMPLE_RATE, floor);

    // Level: −1.5 dBFS peak.
    let peak = 0;
    for (let i = 0; i < gated.length; i += 1) peak = Math.max(peak, Math.abs(gated[i]));
    const scale = peak > 0 ? 0.84 / peak : 1;
    if (scale !== 1) for (let i = 0; i < gated.length; i += 1) gated[i] *= scale;

    const speechRatio = (() => {
      const kept = frameLevels(gated, SAMPLE_RATE);
      const threshold = Math.max(floor * 1.6, 0.002);
      const speech = kept.filter((level) => level >= threshold).length;
      return kept.length === 0 ? 0 : speech / kept.length;
    })();

    if (speechRatio < 0.05) {
      throw new Error('That file is mostly music or noise, not someone speaking. Use a clip where the voice is the only sound.');
    }

    onStep?.(STEP_TEXT.encode);
    const seconds = gated.length / SAMPLE_RATE;
    return {
      wav: encodeWav(gated, SAMPLE_RATE),
      seconds,
      speechRatio,
      peakDb: -1.5,
      note: describe(seconds, speechRatio),
    };
  } finally {
    void context.close();
  }
}

/** Reads back a WAV this module wrote: 16-bit mono PCM. */
export async function wavSamples(blob: Blob): Promise<Float32Array> {
  const buffer = await blob.arrayBuffer();
  if (buffer.byteLength <= 44) return new Float32Array(0);
  const view = new DataView(buffer);
  const tag = (offset: number) =>
    String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return new Float32Array(0);

  let at = 12;
  while (at + 8 <= buffer.byteLength) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'data') {
      const start = at + 8;
      const count = Math.floor(Math.min(size, buffer.byteLength - start) / 2);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i += 1) out[i] = view.getInt16(start + i * 2, true) / 32768;
      return out;
    }
    at += 8 + size + (size % 2);
  }
  return new Float32Array(0);
}

/**
 * Joins several cleaned clips of the same speaker into one sample, sharing the
 * time budget evenly. Two takes cover more of a voice than one, which is what a
 * clone is actually short of, and the join is re-levelled so neither take sits
 * louder than the other.
 */
export async function mergeVoiceSamples(
  samples: readonly VoiceSample[],
  targetSeconds = TARGET_SECONDS,
): Promise<VoiceSample> {
  if (samples.length === 0) throw new Error('Add a recording first.');
  if (samples.length === 1) return samples[0];

  const share = Math.round((targetSeconds / samples.length) * SAMPLE_RATE);
  const parts: Float32Array[] = [];
  for (const sample of samples) {
    const all = await wavSamples(sample.wav);
    if (all.length === 0) continue;
    parts.push(all.subarray(0, Math.min(all.length, Math.max(1, share))));
  }
  if (parts.length === 0) throw new Error('Those clips hold no audio.');

  const joined = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }

  let peak = 0;
  for (let i = 0; i < joined.length; i += 1) peak = Math.max(peak, Math.abs(joined[i]));
  const scale = peak > 0 ? 0.84 / peak : 1;
  for (let i = 0; i < joined.length; i += 1) joined[i] *= scale;

  const levels = frameLevels(joined, SAMPLE_RATE);
  const threshold = Math.max(noiseFloor(levels) * 1.6, 0.002);
  const speech = levels.filter((level) => level >= threshold).length;
  const speechRatio = levels.length === 0 ? 0 : speech / levels.length;
  const seconds = joined.length / SAMPLE_RATE;

  return {
    wav: encodeWav(joined, SAMPLE_RATE),
    seconds,
    speechRatio,
    peakDb: -1.5,
    note: `${describe(seconds, speechRatio)} Joined from ${parts.length} recordings.`,
  };
}

/** Turns the WAV into the data URL the clone function accepts. */
export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('The sample could not be read.'));
    reader.readAsDataURL(blob);
  });
}
