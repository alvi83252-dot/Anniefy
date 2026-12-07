import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Import, Radio, Sparkles } from 'lucide-react';
import { SEED, archiveHighlights, homeFeed, type HomeFeed } from '../lib/catalog';
import { buildSections } from '../lib/recommend';
import { MAIN_MIX, MAIN_MIX_FULL, MAIN_MIX_TOTAL, allTracks, curatedPlaylists } from '../lib/system';
import { greeting } from '../lib/format';
import { toPathId } from '../lib/ids';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { useFullStream } from '../store/fullStream';
import { Shelf } from '../components/shelf';
import { ArtistCard, PlaylistCard, TrackCard } from '../components/rows';
import { Badge, Cover, Empty, ShelfSkeleton } from '../components/ui';
import { GenreStrip } from '../components/genres';
import type { Track } from '../types';

export function HomePage() {
  const user = useApp((state) => state.user);
  const lib = useApp((state) => state.lib);
  const playTracks = usePlayTracks();
  const playRelease = useFullStream((state) => state.playRelease);
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [archivePicks, setArchivePicks] = useState<Track[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    homeFeed()
      .then((value) => {
        if (alive) setFeed(value);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    archiveHighlights(12)
      .then((value) => {
        if (alive) setArchivePicks(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const pool = useMemo(
    () =>
      allTracks(
        feed?.trending ?? [],
        feed?.fresh ?? [],
        feed?.underground ?? [],
        lib.liked,
        lib.history.map((entry) => entry.track),
        SEED.tracks,
      ),
    [feed, lib.liked, lib.history],
  );

  const personalised = useMemo(() => buildSections(lib, pool), [lib, pool]);
  const editorial = useMemo(() => curatedPlaylists().slice(0, 12), []);
  const jumpBack = lib.history.slice(0, 10).map((entry) => entry.track);
  const artists = useMemo(() => SEED.artists.slice(0, 12), []);

  const loading = !feed && !failed;

  return (
    <div className="space-y-10">
      <section className="relative overflow-hidden rounded-3xl border border-line card-grad">
        <div className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-violet/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 right-10 h-72 w-72 rounded-full bg-mint/15 blur-3xl" />
        <div className="relative grid gap-8 p-5 sm:p-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <Badge tone="mint">
              <Sparkles className="h-3 w-3" /> Your playlist, imported
            </Badge>
            <h1 className="mt-4 font-display text-3xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
              {MAIN_MIX.name} is on repeat.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-fog">
              All {MAIN_MIX_TOTAL} songs from your playlist live here.{' '}
              {MAIN_MIX_FULL > 0
                ? `${MAIN_MIX_FULL} stream in full from independent uploads, and the other ${MAIN_MIX_TOTAL - MAIN_MIX_FULL} play in full in YouTube’s official player — never a remix in place of the original.`
                : `Every song has an official YouTube upload, so each one plays in full inside Anniefy — never a remix in place of the original.`}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void playRelease(MAIN_MIX.tracks, MAIN_MIX.name, MAIN_MIX)}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink shadow-lg shadow-violet/25 transition hover:scale-[1.02] disabled:opacity-50"
              >
                Play all {MAIN_MIX_TOTAL} songs
              </button>
              <Link
                to="/dj"
                className="inline-flex items-center gap-2 rounded-full border border-mint/40 bg-mint/10 px-5 py-2.5 text-sm font-semibold text-mint transition hover:border-mint/70"
              >
                <Radio className="h-4 w-4" /> Let the DJ take over
              </Link>
              <Link
                to={`/playlist/${toPathId(MAIN_MIX.id)}`}
                className="inline-flex items-center gap-2 rounded-full border border-line px-5 py-2.5 text-sm font-medium text-chalk transition hover:border-violet/50"
              >
                Open the playlist <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/import"
                className="inline-flex items-center gap-2 px-1 text-sm text-fog transition hover:text-chalk"
              >
                <Import className="h-4 w-4" /> Import another
              </Link>
            </div>
            <p className="mt-4 text-xs text-fog/80">
              {user ? `${greeting()}, ${user.name.split(' ')[0]}.` : `${greeting()}.`} No subscription, no ads — just music.
            </p>
          </div>

          <div className="relative hidden h-56 lg:block">
            {MAIN_MIX.tracks
              .filter((track) => track.art)
              .slice(0, 3)
              .map((track, index) => (
                <div
                  key={track.id}
                  className="absolute w-40 shadow-2xl shadow-black/60"
                  style={{
                    left: `${index * 76}px`,
                    top: `${index % 2 === 0 ? 8 : 42}px`,
                    transform: `rotate(${(index - 1) * 7}deg)`,
                    zIndex: 3 - index,
                  }}
                >
                  <Cover src={track.art} alt={track.title} className="aspect-square w-full" rounded="rounded-2xl" />
                </div>
              ))}
          </div>
        </div>
      </section>

      {failed ? (
        <p className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-fog">
          The live catalogue is unreachable right now, so you are listening to the bundled collection. Everything
          you see is still playable.
        </p>
      ) : null}

      {jumpBack.length > 0 ? (
        <Shelf title="Jump back in" subtitle="Picked up where you left off">
          {jumpBack.map((track, index) => (
            <TrackCard key={track.id} track={track} onPlay={() => playTracks(jumpBack, index, 'Jump back in')} />
          ))}
        </Shelf>
      ) : null}

      {personalised.map((section) => (
        <Shelf key={section.id} title={section.title} subtitle={section.reason}>
          {section.tracks.map((track, index) => (
            <TrackCard
              key={track.id}
              track={track}
              onPlay={() => playTracks(section.tracks, index, section.title)}
            />
          ))}
        </Shelf>
      ))}

      {loading ? (
        <div className="space-y-8">
          <ShelfSkeleton />
          <ShelfSkeleton />
        </div>
      ) : null}

      {feed && feed.trending.length > 0 ? (
        <Shelf title="Trending now" subtitle="What independent listeners are playing this week">
          {feed.trending.map((track, index) => (
            <TrackCard key={track.id} track={track} onPlay={() => playTracks(feed.trending, index, 'Trending now')} />
          ))}
        </Shelf>
      ) : null}

      {archivePicks.length > 0 ? (
        <Shelf
          title="From the Internet Archive"
          subtitle="Netlabel releases and live recordings · open licences, streamed in full"
        >
          {archivePicks.map((track, index) => (
            <TrackCard
              key={track.id}
              track={track}
              onPlay={() => playTracks(archivePicks, index, 'Internet Archive')}
            />
          ))}
        </Shelf>
      ) : null}

      <Shelf
        title="Curated for the platform"
        subtitle="Hand-built shelves and editorial picks from independent artists"
      >
        {editorial.map((playlist) => (
          <PlaylistCard
            key={playlist.id}
            playlist={playlist}
            onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
          />
        ))}
      </Shelf>

      {feed && feed.fresh.length > 0 ? (
        <Shelf title="New and notable" subtitle="Recent uploads worth your ears">
          {feed.fresh.map((track, index) => (
            <TrackCard key={track.id} track={track} onPlay={() => playTracks(feed.fresh, index, 'New and notable')} />
          ))}
        </Shelf>
      ) : null}

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Browse by genre</h2>
            <p className="mt-1 text-sm text-fog">Eleven rooms, one free library</p>
          </div>
          <Link to="/discover" className="shrink-0 text-sm text-violet hover:underline">
            See all
          </Link>
        </div>
        <GenreStrip />
      </section>

      {artists.length > 0 ? (
        <Shelf title="Artists to follow" subtitle="Independent creators you can follow for updates">
          {artists.map((artist) => (
            <ArtistCard key={artist.id} artist={artist} />
          ))}
        </Shelf>
      ) : null}

      {feed && feed.underground.length > 0 ? (
        <Shelf title="Underground" subtitle="Below the surface, straight from the uploads">
          {feed.underground.map((track, index) => (
            <TrackCard
              key={track.id}
              track={track}
              onPlay={() => playTracks(feed.underground, index, 'Underground')}
            />
          ))}
        </Shelf>
      ) : null}

      {!loading && jumpBack.length === 0 && personalised.length === 0 ? (
        <Empty
          title="Your first listen starts here"
          message="Play anything once and Anniefy will start building a home feed around your taste — no account required."
          action={
            <Link
              to="/discover"
              className="rounded-full bg-chalk px-5 py-2.5 text-sm font-semibold text-ink"
            >
              Explore genres
            </Link>
          }
        />
      ) : null}

      <p className="pb-2 text-center text-xs leading-relaxed text-fog/70">
        Every full stream comes straight from the source that hosts it — Audius, the Internet Archive or Jamendo.
        Support the artists by following, sharing and opening the original upload.{' '}
        <Link to="/sources" className="text-violet hover:underline">
          See every music source
        </Link>
      </p>
    </div>
  );
}
