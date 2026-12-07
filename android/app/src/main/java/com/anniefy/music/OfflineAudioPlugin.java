package com.anniefy.music;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Saves a song Anniefy may stream to app-private storage, so it plays with no
 * connection.
 *
 * The file goes to `filesDir/offline/`, which is private to Anniefy and needs no
 * storage permission. {@link PlaybackService} then plays it through a `file://`
 * URI, so the notification and lock-screen controls keep working offline. The
 * WebView only stores the metadata; it never touches the bytes.
 */
@CapacitorPlugin(name = "OfflineAudio")
public class OfflineAudioPlugin extends Plugin {

  private static final int CONNECT_TIMEOUT = 20_000;
  private static final int READ_TIMEOUT = 30_000;
  /** Progress is reported at most this often while a file downloads. */
  private static final long REPORT_GAP_MS = 400;

  private File folder() {
    File dir = new File(getContext().getFilesDir(), "offline");
    if (!dir.exists()) dir.mkdirs();
    return dir;
  }

  private static String safeId(String id) {
    return id.replaceAll("[^A-Za-z0-9_-]", "_");
  }

  @PluginMethod
  public void save(PluginCall call) {
    String id = call.getString("id");
    String url = call.getString("url");
    if (id == null || id.isEmpty() || url == null || url.isEmpty()) {
      call.reject("A song id and an audio URL are required.");
      return;
    }
    new Thread(() -> download(call, id, url), "anniefy-offline").start();
  }

  private void download(PluginCall call, String id, String url) {
    HttpURLConnection connection = null;
    File partial = null;
    try {
      connection = (HttpURLConnection) new URL(url).openConnection();
      connection.setInstanceFollowRedirects(true);
      connection.setConnectTimeout(CONNECT_TIMEOUT);
      connection.setReadTimeout(READ_TIMEOUT);
      connection.setRequestProperty("User-Agent", "Anniefy/1.0");
      connection.setRequestProperty("Accept", "audio/*,*/*");

      int status = connection.getResponseCode();
      if (status < 200 || status >= 300) {
        throw new IllegalStateException("The source answered " + status + ".");
      }

      long total = connection.getContentLengthLong();
      String type = connection.getContentType();
      String base = safeId(id);
      partial = new File(folder(), base + ".part");
      byte[] buffer = new byte[64 * 1024];
      long received = 0;
      long reported = 0;

      try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(partial)) {
        int read;
        while ((read = in.read(buffer)) != -1) {
          out.write(buffer, 0, read);
          received += read;
          long now = System.currentTimeMillis();
          if (now - reported > REPORT_GAP_MS) {
            reported = now;
            JSObject progress = new JSObject();
            progress.put("id", id);
            progress.put("received", received);
            progress.put("total", total);
            notifyListeners("progress", progress);
          }
        }
        out.flush();
      }

      if (received == 0) throw new IllegalStateException("The source returned no audio.");

      File target = new File(folder(), base + "." + extensionFor(type, url));
      if (target.exists() && !target.delete()) {
        throw new IllegalStateException("Could not replace the saved copy.");
      }
      if (!partial.renameTo(target)) {
        throw new IllegalStateException("Could not store the audio on this device.");
      }
      partial = null;

      JSObject result = new JSObject();
      result.put("path", "file://" + target.getAbsolutePath());
      result.put("bytes", received);
      result.put("contentType", type);
      resolve(call, result);
    } catch (Exception error) {
      if (partial != null && partial.exists()) partial.delete();
      reject(call, error.getMessage() == null ? "The download failed." : error.getMessage());
    } finally {
      if (connection != null) connection.disconnect();
    }
  }

  @PluginMethod
  public void remove(PluginCall call) {
    String id = call.getString("id");
    if (id != null && !id.isEmpty()) {
      String base = safeId(id);
      File[] files = folder().listFiles();
      if (files != null) {
        for (File file : files) {
          String name = file.getName();
          if (name.equals(base) || name.startsWith(base + ".")) file.delete();
        }
      }
    }
    call.resolve();
  }

  @PluginMethod
  public void clear(PluginCall call) {
    File[] files = folder().listFiles();
    if (files != null) {
      for (File file : files) file.delete();
    }
    call.resolve();
  }

  /** Media3 picks its extractor from the file extension, so keep it honest. */
  static String extensionFor(String type, String url) {
    if (type != null) {
      String base = type.split(";")[0].trim().toLowerCase(Locale.ROOT);
      switch (base) {
        case "audio/mpeg":
        case "audio/mp3":
          return "mp3";
        case "audio/mp4":
        case "audio/x-m4a":
        case "audio/aac":
          return "m4a";
        case "audio/ogg":
          return "ogg";
        case "audio/wav":
        case "audio/x-wav":
          return "wav";
        case "audio/flac":
        case "audio/x-flac":
          return "flac";
        case "audio/webm":
          return "webm";
        default:
          break;
      }
    }
    Matcher match = Pattern.compile("\\.([a-z0-9]{2,4})(?:\\?|#|$)").matcher(url.toLowerCase(Locale.ROOT));
    if (match.find()) {
      String ext = match.group(1);
      if ("oga".equals(ext)) return "ogg";
      if ("mp3".equals(ext) || "m4a".equals(ext) || "aac".equals(ext) || "ogg".equals(ext) || "wav".equals(ext)
        || "flac".equals(ext) || "webm".equals(ext)) {
        return ext;
      }
    }
    return "mp3";
  }

  private void resolve(PluginCall call, JSObject value) {
    if (getActivity() == null) {
      call.resolve(value);
      return;
    }
    getActivity().runOnUiThread(() -> call.resolve(value));
  }

  private void reject(PluginCall call, String message) {
    if (getActivity() == null) {
      call.reject(message);
      return;
    }
    getActivity().runOnUiThread(() -> call.reject(message));
  }
}
