import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import { GENRES, genreTracks, MOODS } from '../lib/catalog';
import { curatedPlaylists } from '../lib/system';
import { usePlayTracks } from '../lib/usePlay';
import { Shelf } from '../components/shelf';
import { GenreGrid } from '../components/genres';
import { PlaylistCard, TrackCard } from '../components/rows';
import { Badge, Empty, RowsSkeleton, Skeleton } from '../components/ui';
import type { Track } from '../types';

export function DiscoverPage() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('genre') ?? '';
  const meta = GENRES.find((genre) => genre.value === selected) ?? null;

  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [mood, setMood] = useState('All');
  const playTracks = usePlayTracks();
  const editorial = useMemo(() => curatedPlaylists().slice(0, 10), []);

  useEffect(() => {
    if (!selected) {
      setTracks([]);
      return;
    }
    let alive = true;
    setLoading(true);
    setMood('All');
    genreTracks(selected)
      .then((value) => {
        if (alive) setTracks(value);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selected]);

  const filtered = useMemo(
    () =>
      mood === 'All'
        ? tracks
        : tracks.filter((track) => (track.mood ?? '').toLowerCase().includes(mood.toLowerCase())),
    [tracks, mood],
  );

  if (!selected) {
    return (
      <div className="space-y-10">
        <header>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Discover</h1>
          <p className="mt-2 max-w-xl text-sm text-fog">
            Independent music across eleven genres. Pick a room, or follow the curated shelves below.
          </p>
        </header>

        <GenreGrid />

        <Shelf title="Curated playlists" subtitle="Built by Anniefy and imported from your account">
          {editorial.map((playlist) => (
            <PlaylistCard
              key={playlist.id}
              playlist={playlist}
              onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
            />
          ))}
        </Shelf>

        <section className="rounded-3xl border border-line bg-surface/60 p-5 sm:p-6">
          <h2 className="font-display text-lg font-semibold">How the catalogue works</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">
            Every song Anniefy streams itself comes from a source that authorises it: independent uploads on the
            Audius network, open-licence releases in the Internet Archive, and Creative Commons music from Jamendo.
            Search also reaches Deezer's catalogue, so a song that lives on a major label can still be found by
            name — it plays in full inside Deezer's own player, because Anniefy holds no licence to stream it.
            Playlists imported from Spotify are matched to open uploads of the same recording and play here, in
            Anniefy&apos;s own player.{' '}
            <Link to="/sources" className="text-violet hover:underline">
              Every source, with its licence and limits
            </Link>
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <button
        type="button"
        onClick={() => setParams({})}
        className="inline-flex items-center gap-2 text-sm text-fog transition hover:text-chalk"
      >
        <ArrowLeft className="h-4 w-4" /> All genres
      </button>

      <header className="relative overflow-hidden rounded-3xl border border-line bg-gradient-to-br p-5 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-violet/25 blur-3xl" />
        <Badge tone="mint">Genre</Badge>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-5xl">
          {meta?.label ?? selected}
        </h1>
        <p className="mt-2 max-w-lg text-sm text-fog">{meta?.blurb ?? 'Independent uploads in this genre.'}</p>
        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => playTracks(filtered, 0, meta?.label ?? selected)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 rounded-full bg-chalk px-5 py-2.5 text-sm font-semibold text-ink transition hover:scale-[1.02] disabled:opacity-50"
          >
            <Play className="h-4 w-4 fill-ink" /> Play {meta?.label ?? selected}
          </button>
          <Link to="/search" className="text-sm text-fog hover:text-chalk">
            Search something specific
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {['All', ...MOODS].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setMood(value)}
            className={
              value === mood
                ? 'rounded-full bg-chalk px-3.5 py-1.5 text-xs font-semibold text-ink'
                : 'rounded-full border border-line px-3.5 py-1.5 text-xs text-fog transition hover:border-violet/40 hover:text-chalk'
            }
          >
            {value}
          </button>
        ))}
      </div>

      {loading ? (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }, (_, index) => (
              <div key={index} className="space-y-2">
                <Skeleton className="aspect-square w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            ))}
          </div>
          <RowsSkeleton count={3} />
        </>
      ) : filtered.length === 0 ? (
        <Empty
          title="Nothing in this mood yet"
          message="Try another mood or browse a different genre — the catalogue changes every week as artists upload."
          action={
            <button
              type="button"
              onClick={() => setMood('All')}
              className="rounded-full border border-line px-4 py-2 text-sm"
            >
              Show everything
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filtered.map((track, index) => (
            <TrackCard
              key={track.id}
              track={track}
              fluid
              onPlay={() => playTracks(filtered, index, `${meta?.label ?? selected}${mood !== 'All' ? ` · ${mood}` : ''}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
