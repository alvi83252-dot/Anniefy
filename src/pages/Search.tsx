import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, X } from 'lucide-react';
import { searchAll } from '../lib/catalog';
import { curatedPlaylists } from '../lib/system';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { ArtistCard, PlaylistCard, TrackRow } from '../components/rows';
import { Empty, RowsSkeleton, SectionHeader } from '../components/ui';
import { GenreStrip } from '../components/genres';
import type { ProviderReport } from '../lib/providers/types';
import type { Artist, Playlist, Track } from '../types';

type Results = { tracks: Track[]; artists: Artist[]; playlists: Playlist[]; reports: ProviderReport[] };
const EMPTY: Results = { tracks: [], artists: [], playlists: [], reports: [] };
type Tab = 'all' | 'tracks' | 'artists' | 'playlists';

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') ?? '';
  const [query, setQuery] = useState(initial);
  const [tab, setTab] = useState<Tab>('all');
  const [results, setResults] = useState<Results>(EMPTY);
  const [loading, setLoading] = useState(false);
  const recent = useApp((state) => state.db.recentSearches);
  const addSearch = useApp((state) => state.addSearch);
  const clearSearches = useApp((state) => state.clearSearches);
  const playTracks = usePlayTracks();
  const curated = useMemo(() => curatedPlaylists(), []);

  useEffect(() => {
    const next = params.get('q') ?? '';
    setQuery((current) => (current === next ? current : next));
    if (next) setTab('all');
    // Only react to URL changes (deep links, recent-search chips).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(() => {
    const value = query.trim();
    if (value.length === 0) {
      setResults(EMPTY);
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = window.setTimeout(() => {
      searchAll(value)
        .then((next) => setResults(next))
        .catch(() => setResults(EMPTY))
        .finally(() => setLoading(false));
    }, 320);
    return () => window.clearTimeout(handle);
  }, [query]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    addSearch(value);
    setParams({ q: value });
  };

  const localPlaylists = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return [];
    return curated.filter(
      (playlist) =>
        playlist.name.toLowerCase().includes(value) ||
        playlist.description.toLowerCase().includes(value) ||
        playlist.provider.toLowerCase().includes(value),
    );
  }, [curated, query]);

  const playlists = useMemo(() => [...localPlaylists, ...results.playlists], [localPlaylists, results.playlists]);
  const hasResults = results.tracks.length + results.artists.length + playlists.length > 0;
  const fullHere = results.tracks.filter((track) => track.playable && track.streamKind !== 'preview').length;
  const elsewhere = results.tracks.length - fullHere;
  const previews = results.tracks.filter((track) => track.streamKind === 'preview').length;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Search</h1>
        <form onSubmit={submit} className="mt-4">
          <label className="relative block max-w-2xl">
            <span className="sr-only">Search songs, artists, albums and playlists</span>
            <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fog" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Any song, artist, album or playlist"
              autoFocus
              className="h-12 w-full rounded-2xl border border-line bg-surface pl-12 pr-11 text-base outline-none transition placeholder:text-fog/70 focus:border-violet/60"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setParams({});
                }}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-fog hover:text-chalk"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </label>
        </form>
      </header>

      {query.trim() ? (
        <>
          <div className="flex flex-wrap gap-2">
            {(['all', 'tracks', 'artists', 'playlists'] as Tab[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={
                  tab === value
                    ? 'rounded-full bg-chalk px-4 py-1.5 text-xs font-semibold capitalize text-ink'
                    : 'rounded-full border border-line px-4 py-1.5 text-xs capitalize text-fog transition hover:text-chalk'
                }
              >
                {value}
              </button>
            ))}
          </div>

          {!loading && results.reports.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-fog">
              <span className="uppercase tracking-wider">Sources</span>
              {results.reports.map((report) => (
                <span
                  key={report.id}
                  title={
                    report.error
                      ? `${report.name}: ${report.error}`
                      : `${report.tracks} results in ${report.ms} ms`
                  }
                  className={
                    report.error
                      ? 'rounded-full border border-line px-2.5 py-1 text-fog/60'
                      : 'rounded-full border border-line px-2.5 py-1'
                  }
                >
                  {report.name} · {report.error ? 'unavailable' : report.tracks}
                </span>
              ))}
            </div>
          ) : null}

          {loading ? <RowsSkeleton count={6} /> : null}

          {!loading && !hasResults ? (
            <Empty
              title={`No results for “${query.trim()}”`}
              message="Try a different spelling, a partial artist name, or browse a genre instead. Every connected source was searched — see the source strip above for which ones answered."
              action={
                <Link to="/discover" className="rounded-full border border-line px-4 py-2 text-sm">
                  Browse genres
                </Link>
              }
            />
          ) : null}

          {!loading && results.tracks.length > 0 && tab !== 'artists' && tab !== 'playlists' ? (
            <section>
              <SectionHeader
                title="Songs"
                subtitle={
                  elsewhere > 0
                    ? `${results.tracks.length} songs · ${fullHere} stream in full here, ${elsewhere} play in their own player${previews > 0 ? ` (${previews} previews)` : ''}`
                    : `${results.tracks.length} full songs`
                }
              />
              <div className="space-y-0.5">
                {results.tracks.slice(0, tab === 'all' ? 8 : 100).map((track, index) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    position={index}
                    onPlay={() => playTracks(results.tracks, index, `Search · ${query.trim()}`)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {!loading && results.artists.length > 0 && tab !== 'tracks' && tab !== 'playlists' ? (
            <section>
              <SectionHeader title="Artists" subtitle={`${results.artists.length} artists`} />
              <div className="flex gap-4 overflow-x-auto pb-2">
                {results.artists.map((artist) => (
                  <ArtistCard key={artist.id} artist={artist} />
                ))}
              </div>
            </section>
          ) : null}

          {!loading && playlists.length > 0 && tab !== 'tracks' && tab !== 'artists' ? (
            <section>
              <SectionHeader title="Playlists" subtitle={`${playlists.length} playlists`} />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {playlists.slice(0, tab === 'all' ? 10 : 30).map((playlist) => (
                  <PlaylistCard
                    key={playlist.id}
                    playlist={playlist}
                    fluid
                    onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : (
        <>
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-fog">Recent searches</h2>
              {recent.length > 0 ? (
                <button type="button" onClick={clearSearches} className="text-xs text-fog hover:text-chalk">
                  Clear
                </button>
              ) : null}
            </div>
            {recent.length === 0 ? (
              <p className="text-sm text-fog">
                Nothing yet. Try “lo-fi”, an artist you like, or paste a Spotify playlist on the import page.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {recent.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setQuery(value);
                      setParams({ q: value });
                    }}
                    className="rounded-full border border-line px-3.5 py-1.5 text-sm text-fog transition hover:border-violet/40 hover:text-chalk"
                  >
                    {value}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-fog">Browse genres</h2>
            <GenreStrip />
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-fog">Curated playlists</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {curated.slice(0, 10).map((playlist) => (
                <PlaylistCard
                  key={playlist.id}
                  playlist={playlist}
                  fluid
                  onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
