import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { initInstallPrompt } from './store/pwa';
import { initUpdateCheck } from './store/update';
import { registerServiceWorker } from './lib/pwa';
import { initNativeShell } from './lib/nativeShell';
import { warmProviders } from './lib/providers/registry';
import { applyBackground, savedBackground } from './lib/theme';
import { useApp } from './store/app';
import { useOffline } from './store/offline';

// The chosen backdrop is applied before the first render so nothing flashes.
applyBackground(savedBackground());

// The service worker caches the app shell only, never audio or user data.
registerServiceWorker();
initInstallPrompt();
// In the Android app, asks the publish channel whether a newer build exists.
initUpdateCheck();
initNativeShell();
// Warms the provider caches while the app is idle, once per session.
warmProviders();
// Restores a saved Supabase session, so signing in survives closing the app.
void useApp.getState().initAuth();
// Reads the songs saved on this device, so they play without a connection.
void useOffline.getState().init();

// GitHub Pages serves 404.html for deep links. That page stores the requested
// path and redirects to the app root; restore it before the router mounts.
const redirect = sessionStorage.getItem('anniefy:redirect');
if (redirect) {
  sessionStorage.removeItem('anniefy:redirect');
  window.history.replaceState(null, '', redirect);
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

// Let the boot animation play for a beat, then fade it out over the app.
const boot = document.getElementById('boot');
if (boot) {
  window.setTimeout(() => {
    boot.dataset.out = 'true';
    window.setTimeout(() => boot.remove(), 600);
  }, 420);
}
