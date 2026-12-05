import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { fmtCount, relTime } from '../lib/format';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { TrackRow } from '../components/rows';
import { Empty } from '../components/ui';

export function RecentlyPlayedPage() {
  const lib = useApp((state) => state.lib);
  const clearHistory = useApp((state) => state.clearHistory);
  const playTracks = usePlayTracks();

  const tracks = lib.history.map((entry) => entry.track);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-mint">
            <History className="h-3.5 w-3.5" /> Listening history
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">Recently Played</h1>
          <p className="mt-2 text-sm text-fog">
            {fmtCount(lib.history.length)} entries · saved on this device only
          </p>
        </div>
        {lib.history.length > 0 ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => playTracks(tracks, 0, 'Recently played')}
              className="rounded-full bg-chalk px-4 py-2 text-sm font-semibold text-ink"
            >
              Play all
            </button>
            <button
              type="button"
              onClick={clearHistory}
              className="rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:border-pink/40 hover:text-pink"
            >
              Clear history
            </button>
          </div>
        ) : null}
      </header>

      {lib.history.length === 0 ? (
        <Empty
          title="Nothing played yet"
          message="Your last 250 plays land here automatically, with timestamps, so you can pick the thread back up."
          action={
            <Link to="/" className="rounded-full border border-line px-4 py-2 text-sm">
              Go to Home
            </Link>
          }
        />
      ) : (
        <div className="space-y-1">
          {lib.history.map((entry, index) => (
            <div key={`${entry.track.id}-${entry.at}`} className="space-y-1">
              <p className="px-2 text-[11px] uppercase tracking-wider text-fog/70">{relTime(entry.at)}</p>
              <TrackRow
                track={entry.track}
                position={index}
                showAlbum={false}
                onPlay={() => playTracks(tracks, index, 'Recently played')}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
