import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.anniefy.music',
  appName: 'Anniefy',
  webDir: 'dist',
  // The Android app loads the built website from its bundled assets and talks to
  // the same public APIs (Audius, artwork CDNs) as the deployed site.
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#07070a',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      launchAutoHide: true,
      backgroundColor: '#07070a',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#07070a',
      overlaysWebView: false,
    },
  },
};

export default config;
