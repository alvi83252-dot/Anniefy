import { Clock3, Heart, Shuffle } from 'lucide-react';
import { fmtCount, fmtLong } from '../lib/format';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { usePlayer } from '../store/player';
import { TrackRow } from '../components/rows';
import { Empty, PlayButton } from '../components/ui';
import { Link } from 'react-router-dom';

export function LikedPage() {
  const lib = useApp((state) => state.lib);
  const playTracks = usePlayTracks();
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);
  const shuffle = usePlayer((state) => state.shuffle);

  const totalMs = lib.liked.reduce((sum, track) => sum + track.durationMs, 0);
  const playable = lib.liked.filter((track) => track.playable);

  const shufflePlay = () => {
    if (!shuffle) toggleShuffle();
    playTracks(playable.length > 0 ? playable : lib.liked, 0, 'Liked Songs');
  };

  return (
    <div className="space-y-7">
      <header className="flex flex-col gap-5 rounded-3xl border border-line card-grad p-5 sm:flex-row sm:items-end sm:p-7">
        <div className="grid h-36 w-36 shrink-0 place-items-center self-center rounded-2xl bg-gradient-to-br from-pink via-violet to-mint shadow-2xl shadow-violet/30 sm:self-auto">
          <Heart className="h-14 w-14 fill-ink text-ink" />
        </div>
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-widest text-mint">Collection</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Liked Songs</h1>
          <p className="mt-2 text-sm text-fog">
            {fmtCount(lib.liked.length)} songs · {fmtLong(totalMs)} · {playable.length} stream here
          </p>
          {lib.liked.length > 0 ? (
            <div className="mt-5 flex items-center gap-3">
              <PlayButton
                onClick={() => playTracks(playable.length > 0 ? playable : lib.liked, 0, 'Liked Songs')}
                label="Play Liked Songs"
                size="lg"
              />
              <button
                type="button"
                onClick={shufflePlay}
                className="grid h-11 w-11 place-items-center rounded-full border border-line text-fog transition hover:border-mint/40 hover:text-mint"
                aria-label="Shuffle Liked Songs"
              >
                <Shuffle className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {lib.liked.length === 0 ? (
        <Empty
          title="Your heart is ready"
          message="Save songs as you listen and they collect here. Liked Songs are unlimited and never locked behind a plan."
          action={
            <Link to="/discover" className="rounded-full bg-chalk px-5 py-2.5 text-sm font-semibold text-ink">
              Discover music
            </Link>
          }
        />
      ) : (
        <section>
          <div className="mb-2 hidden grid-cols-[2rem_1fr_10rem_5rem_3rem] gap-3 px-2 text-[11px] uppercase tracking-wider text-fog sm:grid sm:grid-cols-[2rem_minmax(0,1fr)_10rem_5rem_3rem]">
            <span>#</span>
            <span>Title</span>
            <span className="hidden xl:block">Album</span>
            <span className="flex items-center justify-end gap-1">
              <Clock3 className="h-3.5 w-3.5" />
            </span>
            <span />
          </div>
          <div className="space-y-0.5">
            {lib.liked.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                position={index}
                onPlay={() => playTracks(lib.liked, index, 'Liked Songs')}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
