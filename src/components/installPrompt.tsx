import { X } from 'lucide-react';
import { usePwa } from '../store/pwa';

/** Slim install prompt for browsers that support it (Chrome/Edge/Android). */
export function InstallBanner() {
  const canInstall = usePwa((state) => state.canInstall);
  const dismissed = usePwa((state) => state.dismissed);
  const installed = usePwa((state) => state.installed);
  const install = usePwa((state) => state.install);
  const dismiss = usePwa((state) => state.dismiss);

  if (!canInstall || dismissed || installed) return null;

  return (
    <div className="fixed inset-x-0 bottom-[132px] z-[53] px-3 lg:hidden">
      <div className="animate-rise mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-surface/95 p-2.5 shadow-2xl shadow-black/60 backdrop-blur">
        <img
          src={`${import.meta.env.BASE_URL}icons/icon-192.png`}
          alt=""
          width={40}
          height={40}
          className="h-10 w-10 rounded-xl"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Install Anniefy</p>
          <p className="truncate text-[11px] text-fog">Full-screen player, one tap from your home screen.</p>
        </div>
        <button
          type="button"
          onClick={() => void install()}
          className="shrink-0 rounded-full bg-chalk px-3.5 py-1.5 text-xs font-semibold text-ink"
        >
          Install
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Not now"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-fog hover:text-chalk"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
