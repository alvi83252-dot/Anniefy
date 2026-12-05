import { Capacitor } from '@capacitor/core';

/** True inside the packaged Android app (Capacitor), false in a browser. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Installed as a PWA or running as the native app (not a browser tab). */
export function isStandalone(): boolean {
  if (isNativeApp()) return true;
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(standalone || iosStandalone);
}

/**
 * Registers the app-shell service worker. Skipped in development and inside the
 * native app, where Capacitor serves the files from its own local server.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || isNativeApp()) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => undefined);
  });
}
