import { create } from 'zustand';
import { isStandalone } from '../lib/pwa';

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'anniefy.install.dismissed';

interface PwaStore {
  /** Chromium's deferred install prompt, when the browser offers one. */
  prompt: InstallPromptEvent | null;
  installed: boolean;
  dismissed: boolean;
  canInstall: boolean;
  install: () => Promise<'installed' | 'dismissed' | 'unavailable'>;
  dismiss: () => void;
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export const usePwa = create<PwaStore>((set, get) => ({
  prompt: null,
  installed: isStandalone(),
  dismissed: readDismissed(),
  canInstall: false,
  install: async () => {
    const prompt = get().prompt;
    if (!prompt) return 'unavailable';
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') {
      set({ prompt: null, canInstall: false, installed: true });
      return 'installed';
    }
    set({ prompt: null, canInstall: false });
    return 'dismissed';
  },
  dismiss: () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* Private mode: the banner simply returns next visit. */
    }
    set({ dismissed: true });
  },
}));

/** Wires the browser install events once, at startup. */
export function initInstallPrompt(): void {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    usePwa.setState({ prompt: event as InstallPromptEvent, canInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    usePwa.setState({ installed: true, canInstall: false, prompt: null });
  });

  if (isStandalone()) usePwa.setState({ installed: true });
}
