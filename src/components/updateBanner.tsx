import { ArrowUpCircle, X } from 'lucide-react';
import { useUpdate } from '../store/update';

/** Shown in the Android app when the published build is newer than this one. */
export function UpdateBanner() {
  const available = useUpdate((state) => state.available);
  const dismissed = useUpdate((state) => state.dismissed);
  const latest = useUpdate((state) => state.latest);
  const dismiss = useUpdate((state) => state.dismiss);

  if (!available || dismissed || !latest) return null;

  return (
    <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-[54] px-3">
      <div className="animate-rise mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-surface/95 p-2.5 shadow-2xl shadow-black/60 backdrop-blur">
        <ArrowUpCircle className="h-5 w-5 shrink-0 text-mint" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Anniefy {latest.versionName} is ready</p>
          <p className="truncate text-[11px] text-fog">The new build installs over this one.</p>
        </div>
        <a
          href={latest.apkUrl ?? undefined}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded-full bg-chalk px-3.5 py-1.5 text-xs font-semibold text-ink"
        >
          Update
        </a>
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
