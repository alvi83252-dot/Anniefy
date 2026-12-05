import { App as CapacitorApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { player } from './audio';
import { isNativeApp } from './pwa';

/**
 * Android-only shell behaviour: status bar, splash, hardware back button and
 * keeping the JS mirror of native playback in sync after the app resumes.
 * Every call is guarded so the website is untouched.
 */
export function initNativeShell(): void {
  if (!isNativeApp()) return;

  void (async () => {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#07070a' });
    } catch {
      // Older Android versions and edge-to-edge builds ignore these.
    }
  })();

  void CapacitorApp.addListener('backButton', () => {
    // Let the app close a sheet or the full-screen player first.
    const handled = !window.dispatchEvent(new CustomEvent('anniefy:back', { cancelable: true }));
    if (handled) return;

    const canGoBack = (window.history.state && typeof window.history.state.idx === 'number'
      ? window.history.state.idx > 0
      : window.history.length > 1) && !isRoot();
    if (canGoBack) window.history.back();
    else void CapacitorApp.minimizeApp();
  });

  void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) player.refresh();
  });
}

/** Hides the native splash once React has painted its first screen. */
export function hideNativeSplash(): void {
  if (!isNativeApp()) return;
  void SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
}

function isRoot(): boolean {
  const base = import.meta.env.BASE_URL || '/';
  const path = window.location.pathname;
  return path === base || path === `${base}index.html` || path === '/';
}
