package com.anniefy.music;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;

import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(NativePlaybackPlugin.class);
    registerPlugin(OfflineAudioPlugin.class);
    super.onCreate(savedInstanceState);

    // The media notification is a foreground-service notification. Android 13+
    // requires the runtime permission for it to be visible.
    if (
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1001);
    }
  }
}
