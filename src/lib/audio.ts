import type { RepeatMode, Track } from '../types';
import { nativePlayback, toNativeTrack, type NativeState } from './nativePlayback';
import { offlineUrl } from './offline';

export interface PlayerSnapshot {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  buffering: boolean;
  progressMs: number;
  durationMs: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  error: string | null;
  context: string | null;
}

interface Persisted {
  queue: Track[];
  index: number;
  positionMs: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  context: string | null;
}

const STORE_KEY = 'anniefy.player.v1';

/** Rescues a failed stream (e.g. by handing it to the platform's own player). */
export type UnplayableHandler = (track: Track) => boolean;

/**
 * Opens a song Anniefy may not stream in the platform that owns it. `upcoming`
 * is the rest of the set, in order, so a platform that can play several songs in
 * a row takes them all at once.
 */
export type PlatformHandler = (track: Track, upcoming: Track[]) => boolean;

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * One audio element lives outside React so playback survives navigation.
 * The engine owns queue/order logic; React subscribes for rendering only.
 */
class AudioEngine {
  private audio: HTMLAudioElement;
  private baseQueue: Track[] = [];
  private listeners = new Set<(snapshot: PlayerSnapshot) => void>();
  private persistTimer: number | undefined;
  private consecutiveErrors = 0;
  private unplayableHandlers = new Set<UnplayableHandler>();
  private platformHandlers = new Set<PlatformHandler>();
  private pendingSeek: number | null = null;
  /** Media Session position is refreshed at most once a second. */
  private positionSyncedAt = 0;
  /** A restored queue stays silent until the listener presses play. */
  private restorePending = false;
  private restorePositionMs = 0;
  private unsubscribeNative: (() => void) | null = null;

  private state: PlayerSnapshot = {
    queue: [],
    index: -1,
    current: null,
    playing: false,
    buffering: false,
    progressMs: 0,
    durationMs: 0,
    volume: 0.8,
    shuffle: false,
    repeat: 'off',
    error: null,
    context: null,
  };

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.volume = this.state.volume;
    this.audio.addEventListener('timeupdate', () => {
      this.emit({ progressMs: this.audio.currentTime * 1000 });
      this.syncPositionState();
    });
    this.audio.addEventListener('durationchange', () => {
      if (Number.isFinite(this.audio.duration)) this.emit({ durationMs: this.audio.duration * 1000 });
    });
    this.audio.addEventListener('loadedmetadata', () => {
      this.emit({ durationMs: Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : 0 });
      if (this.pendingSeek !== null) {
        this.audio.currentTime = this.pendingSeek;
        this.pendingSeek = null;
      }
    });
    this.audio.addEventListener('play', () => {
      this.emit({ playing: true });
      this.syncMediaSession();
    });
    this.audio.addEventListener('pause', () => {
      this.emit({ playing: false });
      this.syncMediaSession();
    });
    this.audio.addEventListener('waiting', () => this.emit({ buffering: true }));
    this.audio.addEventListener('playing', () => {
      this.consecutiveErrors = 0;
      this.emit({ buffering: false, playing: true, error: null });
    });
    this.audio.addEventListener('canplay', () => this.emit({ buffering: false }));
    this.audio.addEventListener('ended', () => this.next(true));
    this.audio.addEventListener('error', () => this.handleFailure());
    this.audio.addEventListener('timeupdate', () => this.schedulePersist());

    this.restore();

    // On Android the Media3 service is the source of truth for playback.
    if (nativePlayback.available) {
      this.unsubscribeNative = nativePlayback.subscribe((state) => this.applyNativeState(state));
    }
  }

  destroy(): void {
    this.unsubscribeNative?.();
    this.unsubscribeNative = null;
  }

  snapshot(): PlayerSnapshot {
    return { ...this.state };
  }

  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(patch: Partial<PlayerSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener({ ...this.state });
  }

  private schedulePersist(): void {
    if (this.persistTimer !== undefined) return;
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = undefined;
      this.persist();
    }, 1500);
  }

  private persist(): void {
    const payload: Persisted = {
      queue: this.state.queue.slice(0, 300),
      index: this.state.index,
      positionMs: this.state.progressMs,
      volume: this.state.volume,
      shuffle: this.state.shuffle,
      repeat: this.state.repeat,
      context: this.state.context,
    };
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota/private-mode errors: playback still works for this session.
    }
  }

  private restore(): void {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<Persisted>;
      // Every queued song is restored, including the ones only their platform
      // can stream: pressing play on one reopens that platform's player.
      const queue = Array.isArray(saved.queue) ? saved.queue.filter((track) => Boolean(track?.id)) : [];
      if (queue.length === 0) return;
      const index = Math.min(Math.max(0, saved.index ?? 0), queue.length - 1);
      this.baseQueue = [...queue];
      this.emit({
        queue,
        index,
        current: queue[index] ?? null,
        volume: typeof saved.volume === 'number' ? Math.min(1, Math.max(0, saved.volume)) : 0.8,
        shuffle: Boolean(saved.shuffle),
        repeat: saved.repeat === 'all' || saved.repeat === 'one' ? saved.repeat : 'off',
        context: saved.context ?? null,
        progressMs: saved.positionMs ?? 0,
      });
      this.audio.volume = this.state.volume;
      this.restorePending = true;
      this.restorePositionMs = saved.positionMs ?? 0;
      this.syncMediaSession();
    } catch {
      // Corrupt state should never block startup.
    }
  }

  /**
   * A stream that dies (expired URL, dead host) can still be heard if a
   * handler takes it over. Handlers return true when they did.
   */
  onUnplayable(handler: UnplayableHandler): () => void {
    this.unplayableHandlers.add(handler);
    return () => this.unplayableHandlers.delete(handler);
  }

  /**
   * Where a song goes when Anniefy has no licence to stream it. The handler
   * that opens the platform's player returns true; nothing is left playing
   * here first, so the two can never sound at once.
   */
  onNeedsPlatform(handler: PlatformHandler): () => void {
    this.platformHandlers.add(handler);
    return () => this.platformHandlers.delete(handler);
  }

  private handOff(track: Track): void {
    // The rest of the set goes along: a platform player that can continue by
    // itself then does, without this tab having to run between songs.
    const upcoming = this.state.queue.slice(Math.max(0, this.state.index + 1));
    for (const handler of this.platformHandlers) {
      if (handler(track, upcoming)) return;
    }
    this.emit({ error: `“${track.title}” only plays on its own platform — open it from the track menu.` });
  }

  /**
   * The URL a song plays from: its saved copy when it has one, so a downloaded
   * song needs no connection at all (`file://` on Android, `blob:` on the web).
   */
  private sourceFor(track: Track): string | null {
    return offlineUrl(track.id) ?? track.audioUrl;
  }

  private handleFailure(): void {
    const current = this.state.current;
    this.consecutiveErrors += 1;
    const rescued = current
      ? [...this.unplayableHandlers].some((handler) => handler(current))
      : false;
    if (rescued) {
      this.emit({ buffering: false, playing: false, error: null });
      return;
    }
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.emit({
      buffering: false,
      playing: false,
      error: current
        ? offline
          ? `“${current.title}” is not downloaded — connect once to play or save it.`
          : `Could not stream “${current.title}”. Trying the next track.`
        : 'Playback failed.',
    });
    if (this.consecutiveErrors > 3 || this.state.queue.length <= 1) return;
    window.setTimeout(() => this.next(true), 900);
  }

  private syncMediaSession(): void {
    // Android owns the media session (lock screen + notification) through Media3.
    if (nativePlayback.available) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (typeof MediaMetadata === 'undefined') return;
    const session = navigator.mediaSession;
    const current = this.state.current;
    if (!current) return;

    try {
      session.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: current.album ?? 'Anniefy',
        artwork: current.art
          ? [
              { src: current.art, sizes: '480x480', type: 'image/jpeg' },
              { src: current.art, sizes: '512x512', type: 'image/jpeg' },
            ]
          : undefined,
      });
      // The lock screen, headset and car controls all drive these handlers.
      session.playbackState = this.state.playing ? 'playing' : 'paused';
      session.setActionHandler('play', () => this.play());
      session.setActionHandler('pause', () => this.pause());
      session.setActionHandler('previoustrack', () => this.prev());
      session.setActionHandler('nexttrack', () => this.next());
      session.setActionHandler('stop', () => this.pause());
      session.setActionHandler('seekbackward', (details) => {
        this.seek(Math.max(0, this.state.progressMs - (details.seekOffset ?? 10) * 1000));
      });
      session.setActionHandler('seekforward', (details) => {
        this.seek(this.state.progressMs + (details.seekOffset ?? 10) * 1000);
      });
      session.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') this.seek(details.seekTime * 1000);
      });
    } catch {
      // Some browsers reject individual actions; playback still works.
    }
    this.syncPositionState();
  }

  /**
   * Keeps the lock-screen scrubber truthful without writing on every tick.
   * A saved song reports the same way it does online, so controls do not
   * change shape when the connection goes away.
   */
  private syncPositionState(): void {
    if (nativePlayback.available) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const duration = this.state.durationMs;
    if (!duration || !Number.isFinite(duration)) return;
    const now = Date.now();
    if (now - this.positionSyncedAt < 1000) return;
    this.positionSyncedAt = now;
    try {
      navigator.mediaSession.setPositionState({
        duration: duration / 1000,
        position: Math.min(duration, Math.max(0, this.state.progressMs)) / 1000,
        playbackRate: 1,
      });
    } catch {
      // Browsers without position support still show metadata and controls.
    }
  }

  /**
   * Starts a queue with every song in it, in order. A song Anniefy may not
   * stream stays queued and is handed to its platform's own player when it
   * comes up, so a release is never trimmed down to the songs with audio here.
   */
  playQueue(tracks: readonly Track[], startIndex: number, context: string | null): void {
    if (tracks.length === 0) {
      this.emit({ error: 'Nothing in here can be streamed yet — try an independent artist.' });
      return;
    }
    const anchor = Math.min(Math.max(0, startIndex), tracks.length - 1);
    this.baseQueue = [...tracks];
    const ordered = this.state.shuffle
      ? [tracks[anchor], ...shuffleArray(tracks.filter((_, i) => i !== anchor))]
      : [...tracks];
    this.start(ordered, this.state.shuffle ? 0 : anchor, context);
  }

  playTrack(track: Track, context: string | null): void {
    this.baseQueue = [track];
    this.start([track], 0, context);
  }

  private start(queue: Track[], index: number, context: string | null): void {
    const current = queue[index] ?? null;
    this.consecutiveErrors = 0;
    this.pendingSeek = null;
    this.restorePending = false;
    this.emit({
      queue,
      index,
      current,
      context,
      progressMs: 0,
      durationMs: current?.durationMs ?? 0,
      error: null,
      buffering: Boolean(this.state.playing),
    });
    if (!current) return;
    const source = current.playable ? this.sourceFor(current) : null;
    if (!current.playable || !source) {
      // Only the platform that owns this recording may stream it. The local
      // engine stops before that player opens, so one song plays at a time.
      this.audio.pause();
      this.audio.removeAttribute('src');
      if (nativePlayback.available) void nativePlayback.stop();
      this.emit({ playing: false, buffering: false });
      this.handOff(current);
      this.persist();
      return;
    }
    if (nativePlayback.available) {
      this.pushNativeQueue(true, 0);
      this.persist();
      return;
    }
    this.audio.src = source;
    this.audio.currentTime = 0;
    void this.audio.play().catch(() => {
      this.emit({ playing: false, buffering: false });
    });
    this.syncMediaSession();
    this.persist();
  }

  play(): void {
    const current = this.state.current;
    if (nativePlayback.available) {
      if (!current) {
        if (this.state.queue.length > 0) {
          this.start(this.state.queue, Math.max(0, this.state.index), this.state.context);
        }
        return;
      }
      if (this.restorePending) {
        // The restored queue was never handed to the service: send it now, at
        // the saved position, so playback resumes where the listener left off.
        this.restorePending = false;
        this.pushNativeQueue(true, this.restorePositionMs);
        return;
      }
      void nativePlayback.play();
      return;
    }
    if (!current) {
      if (this.state.queue.length > 0) {
        this.start(this.state.queue, Math.max(0, this.state.index), this.state.context);
      }
      return;
    }

    const source = current.playable ? this.sourceFor(current) : null;
    if (!source) {
      this.handOff(current);
      return;
    }

    // A restored queue has no media loaded yet: load it on the first gesture so
    // page load does not fire network or autoplay errors.
    if (this.restorePending) {
      this.restorePending = false;
      this.audio.src = source;
      this.pendingSeek = this.restorePositionMs / 1000;
      this.emit({ progressMs: this.restorePositionMs, durationMs: current.durationMs });
    }

    void this.audio.play().catch(() => this.emit({ playing: false, error: 'Press play once more to allow audio.' }));
  }

  pause(): void {
    if (nativePlayback.available) void nativePlayback.pause();
    else this.audio.pause();
    this.persist();
  }

  /**
   * Holds the record while the DJ speaks. On Android the service owns the
   * deadline, so the song returns by itself even when a locked screen has
   * throttled this WebView and the line's `onEnd` never reaches JavaScript.
   */
  pauseForVoice(releaseMs: number, resumeVolume: number): void {
    if (nativePlayback.available) {
      void nativePlayback.pauseForVoice(releaseMs, resumeVolume);
      return;
    }
    this.audio.pause();
  }

  toggle(): void {
    if (this.state.playing) this.pause();
    else this.play();
  }

  next(auto = false): void {
    const { queue, index, repeat } = this.state;
    if (queue.length === 0) return;
    if (nativePlayback.available) {
      if (auto && repeat === 'one') {
        this.seek(0);
        void nativePlayback.play();
        return;
      }
      void nativePlayback.next();
      return;
    }
    if (auto && repeat === 'one') {
      if (!this.state.current?.audioUrl) {
        this.start(queue, index, this.state.context);
        return;
      }
      this.audio.currentTime = 0;
      void this.audio.play().catch(() => undefined);
      return;
    }
    const nextIndex = index + 1;
    if (nextIndex >= queue.length) {
      if (repeat === 'all') {
        this.start(queue, 0, this.state.context);
      } else {
        this.audio.pause();
        this.emit({ playing: false, progressMs: this.audio.currentTime * 1000 });
      }
      return;
    }
    this.start(queue, nextIndex, this.state.context);
  }

  prev(): void {
    if (nativePlayback.available) {
      if (this.state.progressMs > 3000 || this.state.index === 0) this.seek(0);
      else void nativePlayback.previous();
      return;
    }
    if (this.audio.currentTime > 3 || this.state.index === 0) {
      this.seek(0);
      return;
    }
    this.start(this.state.queue, this.state.index - 1, this.state.context);
  }

  seek(ms: number): void {
    if (!Number.isFinite(ms)) return;
    const seconds = Math.max(0, ms / 1000);
    if (nativePlayback.available) {
      void nativePlayback.seek(seconds * 1000);
    } else if (this.audio.readyState >= 1) this.audio.currentTime = seconds;
    else this.pendingSeek = seconds;
    this.emit({ progressMs: seconds * 1000 });
  }

  setVolume(volume: number): void {
    const clamped = Math.min(1, Math.max(0, volume));
    if (nativePlayback.available) void nativePlayback.setVolume(clamped);
    this.audio.volume = clamped;
    this.state.volume = clamped;
    this.emit({ volume: clamped });
    this.persist();
  }

  toggleShuffle(): void {
    const shuffle = !this.state.shuffle;
    if (nativePlayback.available) {
      // Media3 keeps its own shuffled order; the queue order stays stable.
      this.emit({ shuffle });
      void nativePlayback.setShuffle(shuffle);
      this.persist();
      return;
    }
    if (this.state.current) {
      this.baseQueue = this.state.queue.length ? this.state.queue : this.baseQueue;
      const current = this.state.current;
      if (shuffle) {
        const ordered = [current, ...shuffleArray(this.state.queue.filter((track) => track.id !== current.id))];
        this.emit({ shuffle, queue: ordered, index: 0 });
      } else {
        const ordered = [...this.baseQueue];
        this.emit({ shuffle, queue: ordered, index: Math.max(0, ordered.findIndex((t) => t.id === current.id)) });
      }
    } else {
      this.emit({ shuffle });
    }
    this.persist();
  }

  cycleRepeat(): void {
    const repeat: RepeatMode = this.state.repeat === 'off' ? 'all' : this.state.repeat === 'all' ? 'one' : 'off';
    this.emit({ repeat });
    if (nativePlayback.available) void nativePlayback.setRepeat(repeat);
    this.persist();
  }

  /** Plays a track straight after the current one. */
  enqueue(track: Track): void {
    this.insert(track, this.state.index + 1);
  }

  /** Puts a track at the end of the queue, the way "Add to queue" works. */
  enqueueLast(track: Track): void {
    this.insert(track, this.state.queue.length);
  }

  /**
   * Swaps a queued song for its playable version without moving it in line.
   * That is how a whole release stays complete and in order while the songs
   * without audio here are still being matched.
   */
  replace(id: string, track: Track): void {
    if (!this.state.queue.some((entry) => entry.id === id)) return;
    this.baseQueue = this.baseQueue.map((entry) => (entry.id === id ? track : entry));
    this.emit({ queue: this.state.queue.map((entry) => (entry.id === id ? track : entry)) });
    if (nativePlayback.available) this.pushNativeQueue(this.state.playing, this.state.progressMs);
    this.persist();
  }

  playNext(track: Track): void {
    this.enqueue(track);
  }

  private insert(track: Track, at: number): void {
    const queue = [...this.state.queue];
    const exists = queue.findIndex((entry) => entry.id === track.id);
    if (exists >= 0) queue.splice(exists, 1);
    const position = Math.min(Math.max(0, at), queue.length);
    queue.splice(position, 0, track);
    this.emit({ queue, error: null });
    if (nativePlayback.available) this.pushNativeQueue(this.state.playing, this.state.progressMs);
    this.persist();
  }

  removeAt(index: number): void {
    const queue = [...this.state.queue];
    if (index <= this.state.index) return;
    queue.splice(index, 1);
    this.emit({ queue });
    if (nativePlayback.available) this.pushNativeQueue(this.state.playing, this.state.progressMs);
    this.persist();
  }

  clearQueue(): void {
    if (nativePlayback.available) void nativePlayback.stop();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.emit({
      queue: [],
      index: -1,
      current: null,
      playing: false,
      progressMs: 0,
      durationMs: 0,
      error: null,
    });
    this.persist();
  }

  dismissError(): void {
    this.emit({ error: null });
  }

  /** Re-reads native playback state after the app returns to the foreground. */
  refresh(): void {
    if (!nativePlayback.available) return;
    void nativePlayback.sync();
  }

  /**
   * Native queue index to app queue index. The service only receives songs it
   * can actually play, so a queue with platform songs in it shifts every index
   * after them.
   */
  private nativeMap: number[] = [];

  private pushNativeQueue(autoplay: boolean, positionMs: number): void {
    const current = this.state.current;
    // Media3 can only play files. When the current song belongs to a platform
    // player, the service is stopped rather than handed a silent entry.
    if (current && (!current.playable || !this.sourceFor(current))) {
      void nativePlayback.stop();
      return;
    }
    // A downloaded song is handed to the service as its local file, so the
    // notification and lock screen keep working with no connection at all.
    const tracks = this.state.queue
      .map((track, index) => ({
        track,
        index,
        source: track.playable ? this.sourceFor(track) : null,
      }))
      .filter(
        (entry): entry is { track: Track; index: number; source: string } => Boolean(entry.source),
      );
    const startIndex = Math.max(0, tracks.findIndex((entry) => entry.track.id === current?.id));
    this.nativeMap = tracks.map((entry) => entry.index);
    void nativePlayback.setQueue({
      tracks: tracks.map((entry) => toNativeTrack({ ...entry.track, audioUrl: entry.source })),
      index: startIndex,
      positionMs: Math.max(0, positionMs),
      autoplay,
      volume: this.state.volume,
      shuffle: this.state.shuffle,
      repeat: this.state.repeat,
    });
  }

  private applyNativeState(state: NativeState): void {
    const patch: Partial<PlayerSnapshot> = {
      playing: state.playing,
      buffering: state.buffering,
      progressMs: state.positionMs,
      durationMs: state.durationMs || this.state.current?.durationMs || 0,
      error: state.error ?? null,
    };
    const queueIndex = state.index >= 0 ? this.nativeMap[state.index] : -1;
    if (
      queueIndex !== undefined &&
      queueIndex >= 0 &&
      queueIndex < this.state.queue.length &&
      queueIndex !== this.state.index
    ) {
      patch.index = queueIndex;
      patch.current = this.state.queue[queueIndex] ?? this.state.current;
    }
    this.emit(patch);
  }
}

export const player = new AudioEngine();
