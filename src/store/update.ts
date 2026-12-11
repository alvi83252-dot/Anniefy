import { create } from 'zustand';
import { checkForUpdate, installedBuild, type BuildInfo } from '../lib/appUpdate';
import { isNativeApp } from '../lib/pwa';

interface UpdateStore {
  /** Only the packaged Android app can install a new build. */
  native: boolean;
  checking: boolean;
  current: BuildInfo | null;
  latest: BuildInfo | null;
  available: boolean;
  dismissed: boolean;
  detail: string | null;
  check: () => Promise<void>;
  dismiss: () => void;
}

function readDismissed(versionCode: number | null): boolean {
  if (versionCode === null) return false;
  try {
    return localStorage.getItem('anniefy.update.dismissed') === String(versionCode);
  } catch {
    return false;
  }
}

export const useUpdate = create<UpdateStore>((set, get) => ({
  native: isNativeApp(),
  checking: false,
  current: null,
  latest: null,
  available: false,
  dismissed: false,
  detail: null,

  check: async () => {
    if (!get().native || get().checking) return;
    set({ checking: true });
    try {
      const current = get().current ?? (await installedBuild());
      if (!current) {
        set({ checking: false, detail: 'This build has no version information.' });
        return;
      }
      const result = await checkForUpdate(current);
      if (!result) {
        set({ checking: false, current, detail: 'The update channel could not be reached. Try again later.' });
        return;
      }
      set({
        checking: false,
        current: result.current,
        latest: result.latest,
        available: result.available,
        dismissed: result.available ? readDismissed(result.latest.versionCode) : false,
        detail: result.available
          ? `Build ${result.latest.versionCode} is ready.`
          : 'This is the newest build.',
      });
    } catch {
      set({ checking: false, detail: 'The update channel could not be reached. Try again later.' });
    }
  },

  dismiss: () => {
    const latest = get().latest;
    if (latest) {
      try {
        localStorage.setItem('anniefy.update.dismissed', String(latest.versionCode));
      } catch {
        /* Private mode: the banner returns next launch. */
      }
    }
    set({ dismissed: true });
  },
}));

/** Checks once per launch in the Android app; the website updates on reload. */
export function initUpdateCheck(): void {
  const store = useUpdate.getState();
  if (!store.native) return;
  window.setTimeout(() => void useUpdate.getState().check(), 4000);
}
