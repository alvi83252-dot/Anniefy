package com.anniefy.music;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * JS bridge for {@link PlaybackService}. The web player calls these methods only
 * inside the Android app; in a browser the plugin is never reached.
 */
@CapacitorPlugin(name = "NativePlayback")
public class NativePlaybackPlugin extends Plugin {

  @Override
  public void load() {
    PlaybackService.setStateListener(snapshot -> notifyListeners("state", toJs(snapshot)));
  }

  @Override
  protected void handleOnDestroy() {
    PlaybackService.setStateListener(null);
    super.handleOnDestroy();
  }

  @PluginMethod
  public void setQueue(PluginCall call) {
    JSArray tracks = call.getArray("tracks");
    if (tracks == null) {
      call.reject("A queue is required");
      return;
    }
    int index = call.getInt("index", 0);
    Double positionMs = call.getDouble("positionMs", 0d);
    boolean autoplay = Boolean.TRUE.equals(call.getBoolean("autoplay", true));
    Double volume = call.getDouble("volume", 0.8);
    boolean shuffle = Boolean.TRUE.equals(call.getBoolean("shuffle", false));
    String repeat = call.getString("repeat", "off");

    PlaybackService.submit(
      getContext(),
      service ->
        service.setQueue(
          tracks,
          index,
          positionMs == null ? 0 : positionMs.longValue(),
          autoplay,
          volume == null ? 0.8f : volume.floatValue(),
          shuffle,
          repeat == null ? "off" : repeat
        )
    );
    call.resolve();
  }

  @PluginMethod
  public void play(PluginCall call) {
    PlaybackService.submit(getContext(), PlaybackService::play);
    call.resolve();
  }

  @PluginMethod
  public void pause(PluginCall call) {
    PlaybackService.submit(getContext(), PlaybackService::pause);
    call.resolve();
  }

  @PluginMethod
  public void pauseForVoice(PluginCall call) {
    Double releaseMs = call.getDouble("releaseMs", 5000d);
    Double volume = call.getDouble("volume", 1d);
    long delay = releaseMs == null ? 5000L : releaseMs.longValue();
    float level = volume == null ? 1f : volume.floatValue();
    PlaybackService.submit(getContext(), service -> service.pauseForVoice(delay, level));
    call.resolve();
  }

  @PluginMethod
  public void next(PluginCall call) {
    PlaybackService.submit(getContext(), PlaybackService::next);
    call.resolve();
  }

  @PluginMethod
  public void previous(PluginCall call) {
    PlaybackService.submit(getContext(), PlaybackService::previous);
    call.resolve();
  }

  @PluginMethod
  public void seek(PluginCall call) {
    Double positionMs = call.getDouble("positionMs", 0d);
    long value = positionMs == null ? 0 : positionMs.longValue();
    PlaybackService.submit(getContext(), service -> service.seek(value));
    call.resolve();
  }

  @PluginMethod
  public void setVolume(PluginCall call) {
    Double volume = call.getDouble("volume", 0.8);
    float value = volume == null ? 0.8f : volume.floatValue();
    PlaybackService.submit(getContext(), service -> service.setVolume(value));
    call.resolve();
  }

  @PluginMethod
  public void setShuffle(PluginCall call) {
    boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
    PlaybackService.submit(getContext(), service -> service.setShuffle(enabled));
    call.resolve();
  }

  @PluginMethod
  public void setRepeat(PluginCall call) {
    String mode = call.getString("mode", "off");
    PlaybackService.submit(getContext(), service -> service.setRepeat(mode == null ? "off" : mode));
    call.resolve();
  }

  @PluginMethod
  public void stop(PluginCall call) {
    PlaybackService.submit(getContext(), PlaybackService::stop);
    call.resolve();
  }

  @PluginMethod
  public void getState(PluginCall call) {
    PlaybackService.Snapshot snapshot = PlaybackService.snapshot();
    call.resolve(toJs(snapshot == null ? PlaybackService.Snapshot.idle() : snapshot));
  }

  private static JSObject toJs(PlaybackService.Snapshot snapshot) {
    JSObject state = new JSObject();
    state.put("playing", snapshot.playing);
    state.put("buffering", snapshot.buffering);
    state.put("positionMs", snapshot.positionMs);
    state.put("durationMs", snapshot.durationMs);
    state.put("index", snapshot.index);
    state.put("error", snapshot.error);
    return state;
  }
}
