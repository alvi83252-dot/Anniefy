package com.anniefy.music;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

import com.getcapacitor.JSArray;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Background playback for the Anniefy Android app.
 *
 * Media3 owns the audio session, the queue, the notification and the lock-screen
 * controls, so playback survives screen-off, app suspension and navigation. The
 * WebView is only a remote control: it sends the queue and mirrors the state that
 * this service reports.
 */
public class PlaybackService extends MediaSessionService {

  /** Immutable playback snapshot handed to the WebView. */
  public static final class Snapshot {
    public final boolean playing;
    public final boolean buffering;
    public final long positionMs;
    public final long durationMs;
    public final int index;
    @Nullable public final String error;

    Snapshot(boolean playing, boolean buffering, long positionMs, long durationMs, int index, @Nullable String error) {
      this.playing = playing;
      this.buffering = buffering;
      this.positionMs = positionMs;
      this.durationMs = durationMs;
      this.index = index;
      this.error = error;
    }

    public static Snapshot idle() {
      return new Snapshot(false, false, 0, 0, -1, null);
    }
  }

  public interface StateListener {
    void onState(Snapshot snapshot);
  }

  public interface Action {
    void run(PlaybackService service);
  }

  private static final List<Action> PENDING = new ArrayList<>();
  @Nullable private static PlaybackService instance;
  @Nullable private static StateListener listener;

  @Nullable private ExoPlayer player;
  @Nullable private MediaSession session;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private boolean ticking;
  @Nullable private String lastError;
  /** Set while the record is held for a DJ line; null otherwise. */
  @Nullable private Runnable voiceResume;
  /** Volume the record had before the line ducked it; -1 when unknown. */
  private float voiceVolume = -1f;

  /**
   * Runs a command on the service, starting it if necessary. Commands issued
   * before the service exists are queued and executed in onCreate.
   */
  public static void submit(Context context, Action action) {
    Context app = context.getApplicationContext();
    synchronized (PlaybackService.class) {
      if (instance != null) {
        action.run(instance);
        return;
      }
      PENDING.add(action);
    }
    try {
      app.startService(new Intent(app, PlaybackService.class));
    } catch (RuntimeException ignored) {
      // Android 12+ refuses to start a service from the background. The command
      // is already queued, so it runs the next time the app starts the service
      // instead of taking the app down with it.
    }
  }

  public static void setStateListener(@Nullable StateListener value) {
    listener = value;
  }

  @Nullable
  public static Snapshot snapshot() {
    PlaybackService service = instance;
    if (service == null || service.player == null) return null;
    ExoPlayer current = service.player;
    long duration = current.getDuration();
    return new Snapshot(
      current.isPlaying(),
      current.getPlaybackState() == Player.STATE_BUFFERING,
      Math.max(0, current.getCurrentPosition()),
      duration == C.TIME_UNSET || duration < 0 ? 0 : duration,
      current.getCurrentMediaItemIndex(),
      service.lastError
    );
  }

  @Override
  public void onCreate() {
    super.onCreate();

    player = new ExoPlayer.Builder(this)
      .setAudioAttributes(
        new AudioAttributes.Builder()
          .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
          .setUsage(C.USAGE_MEDIA)
          .build(),
        /* handleAudioFocus = */ true
      )
      // Pause when headphones are unplugged or a Bluetooth device disconnects.
      .setHandleAudioBecomingNoisy(true)
      .build();

    // Keep playing with the screen off. Without a wake mode the device sleeps
    // as soon as it is locked: the decoder thread stops being scheduled and a
    // stream that is still arriving stalls until the phone is unlocked again.
    // WAKE_MODE_NETWORK holds a partial wake lock and keeps the radio up, which
    // is what a network-backed music queue needs.
    player.setWakeMode(C.WAKE_MODE_NETWORK);

    PendingIntent openApp = PendingIntent.getActivity(
      this,
      0,
      new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
    );

    session = new MediaSession.Builder(this, player).setSessionActivity(openApp).build();

    player.addListener(new Player.Listener() {
      @Override
      public void onIsPlayingChanged(boolean isPlaying) {
        updateTicker();
        emit();
      }

      @Override
      public void onPlaybackStateChanged(int playbackState) {
        emit();
      }

      @Override
      public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
        lastError = null;
        emit();
      }

      @Override
      public void onPlayerError(PlaybackException error) {
        lastError = "Could not stream this track.";
        emit();
      }
    });

    List<Action> queued;
    synchronized (PlaybackService.class) {
      instance = this;
      queued = new ArrayList<>(PENDING);
      PENDING.clear();
    }
    for (Action action : queued) {
      action.run(this);
    }
  }

  @Nullable
  @Override
  public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
    return session;
  }

  @Override
  public void onTaskRemoved(@Nullable Intent rootIntent) {
    // Keep the session alive while audio is playing: that is the point of the
    // foreground service. Otherwise release it with the task.
    if (player == null || !player.getPlayWhenReady()) stopSelf();
  }

  @Override
  public void onDestroy() {
    handler.removeCallbacksAndMessages(null);
    if (session != null) {
      session.release();
      session = null;
    }
    if (player != null) {
      player.release();
      player = null;
    }
    synchronized (PlaybackService.class) {
      if (instance == this) instance = null;
    }
    super.onDestroy();
  }

  void setQueue(
    JSArray tracks,
    int index,
    long positionMs,
    boolean autoplay,
    float volume,
    boolean shuffle,
    String repeat
  ) {
    if (player == null) return;

    List<MediaItem> items = new ArrayList<>();
    for (int i = 0; i < tracks.length(); i += 1) {
      JSONObject track = tracks.optJSONObject(i);
      if (track == null) continue;
      String url = track.optString("url", "");
      if (url.isEmpty()) continue;

      MediaMetadata.Builder metadata = new MediaMetadata.Builder()
        .setTitle(track.optString("title", "Unknown track"))
        .setArtist(track.optString("artist", "Unknown artist"))
        .setAlbumTitle(track.optString("album", "Anniefy"))
        .setIsPlayable(true)
        .setIsBrowsable(false);

      String art = track.optString("art", "");
      if (!art.isEmpty()) metadata.setArtworkUri(Uri.parse(art));

      items.add(
        new MediaItem.Builder()
          .setMediaId(track.optString("id", url))
          .setUri(url)
          .setMediaMetadata(metadata.build())
          .build()
      );
    }

    if (items.isEmpty()) return;

    lastError = null;
    cancelVoiceResume();
    int start = Math.max(0, Math.min(index, items.size() - 1));
    // `positionMs` already arrives in milliseconds from the WebView; multiplying
    // it here seeked past the end of the song and made a resumed queue look
    // broken on the lock screen.
    player.setMediaItems(items, start, Math.max(0, positionMs));
    player.setRepeatMode(repeatMode(repeat));
    player.setShuffleModeEnabled(shuffle);
    player.setVolume(volume);
    player.prepare();
    player.setPlayWhenReady(autoplay);
    emit();
  }

  void play() {
    if (player == null) return;
    // An explicit play replaces any pending DJ deadline.
    cancelVoiceResume();
    if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
      player.prepare();
    }
    player.setPlayWhenReady(true);
    emit();
  }

  void pause() {
    if (player == null) return;
    cancelVoiceResume();
    player.pause();
    emit();
  }

  /**
   * Holds the record while the DJ speaks. The deadline is a timer on the
   * service's own handler, not in the WebView: a locked screen throttles
   * JavaScript, so a resume that waited for the line's `onEnd` callback would
   * never happen while the voice — which keeps playing — finished normally.
   * Volume is restored here too, because the un-duck also lived in JavaScript.
   */
  void pauseForVoice(long releaseMs, float resumeVolume) {
    if (player == null) return;
    cancelVoiceResume();
    voiceVolume = resumeVolume;
    player.pause();
    voiceResume = new Runnable() {
      @Override
      public void run() {
        voiceResume = null;
        if (player == null) return;
        if (voiceVolume >= 0f) player.setVolume(Math.max(0f, Math.min(1f, voiceVolume)));
        player.setPlayWhenReady(true);
        emit();
      }
    };
    handler.postDelayed(voiceResume, Math.max(200L, releaseMs));
    emit();
  }

  private void cancelVoiceResume() {
    if (voiceResume == null) return;
    handler.removeCallbacks(voiceResume);
    voiceResume = null;
  }

  void next() {
    if (player == null) return;
    cancelVoiceResume();
    if (player.hasNextMediaItem()) player.seekToNextMediaItem();
    emit();
  }

  void previous() {
    if (player == null) return;
    cancelVoiceResume();
    if (player.hasPreviousMediaItem()) player.seekToPreviousMediaItem();
    else player.seekTo(0);
    emit();
  }

  void seek(long positionMs) {
    if (player == null) return;
    player.seekTo(Math.max(0, positionMs));
    emit();
  }

  void setVolume(float volume) {
    if (player == null) return;
    player.setVolume(Math.max(0f, Math.min(1f, volume)));
  }

  void setShuffle(boolean enabled) {
    if (player == null) return;
    player.setShuffleModeEnabled(enabled);
    emit();
  }

  void setRepeat(String mode) {
    if (player == null) return;
    player.setRepeatMode(repeatMode(mode));
    emit();
  }

  void stop() {
    lastError = null;
    cancelVoiceResume();
    if (player != null) {
      player.stop();
      player.clearMediaItems();
    }
    emit();
    stopSelf();
  }

  private static int repeatMode(String mode) {
    if ("one".equals(mode)) return Player.REPEAT_MODE_ONE;
    if ("all".equals(mode)) return Player.REPEAT_MODE_ALL;
    return Player.REPEAT_MODE_OFF;
  }

  private final Runnable tick = new Runnable() {
    @Override
    public void run() {
      emit();
      if (player != null && player.isPlaying()) handler.postDelayed(this, 500);
      else ticking = false;
    }
  };

  private void updateTicker() {
    if (player != null && player.isPlaying() && !ticking) {
      ticking = true;
      handler.post(tick);
    }
  }

  private void emit() {
    StateListener target = listener;
    Snapshot current = snapshot();
    if (target == null || current == null) return;
    target.onState(current);
  }
}
