import { Link } from 'react-router-dom';
import { Mic2, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { useDj } from '../store/dj';

/**
 * The DJ's line, shown over the music while it speaks (and as a caption when
 * the device has no speech engine or the listener turned the voice off).
 */
export function DjCaption() {
  const enabled = useDj((state) => state.enabled);
  const line = useDj((state) => state.line);
  const speaking = useDj((state) => state.speaking);
  const skipLine = useDj((state) => state.skipLine);

  if (!enabled || !line) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(7.75rem+env(safe-area-inset-bottom))] z-[45] px-3 lg:bottom-[calc(7rem+env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto mx-auto flex max-w-2xl items-start gap-3 rounded-2xl border border-violet/30 bg-[#120f1f]/95 px-3 py-2.5 shadow-2xl shadow-black/50 backdrop-blur">
        <span
          className={cn(
            'relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet via-pink to-mint text-ink',
            speaking && 'animate-pulse',
          )}
          aria-hidden
        >
          <Mic2 className="h-4 w-4" />
        </span>
        <Link to="/dj" className="min-w-0 flex-1" aria-label="Open the DJ">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet">Anniefy DJ</p>
          <p className="mt-0.5 text-[13px] leading-snug text-chalk">{line}</p>
        </Link>
        <button
          type="button"
          onClick={skipLine}
          aria-label="Stop this line"
          title="Stop this line"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-fog transition hover:bg-raised hover:text-chalk"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
