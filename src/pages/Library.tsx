import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, ListMusic, Plus } from 'lucide-react';
import { fmtCount } from '../lib/format';
import { curatedPlaylists } from '../lib/system';
import { SEED } from '../lib/catalog';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { ArtistCard, PlaylistCard, TrackRow } from '../components/rows';
import { Badge, Empty } from '../components/ui';

type Tab = 'playlists' | 'liked' | 'albums' | 'artists';

export function LibraryPage() {
  const user = useApp((state) => state.user);
  const lib = useApp((state) => state.lib);
  const createPlaylist = useApp((state) => state.createPlaylist);
  const playTracks = usePlayTracks();
  const [tab, setTab] = useState<Tab>('playlists');

  const curated = useMemo(() => curatedPlaylists().slice(0, 12), []);
  const artists = lib.following.length > 0 ? lib.following : SEED.artists.slice(0, 12);
  const likedMinutes = lib.liked.reduce((sum, track) => sum + track.durationMs, 0);

  const tabs: { value: Tab; label: string; count: number }[] = [
    { value: 'playlists', label: 'Playlists', count: lib.playlists.length },
    { value: 'liked', label: 'Liked', count: lib.liked.length },
    { value: 'albums', label: 'Albums', count: curated.length },
    { value: 'artists', label: 'Artists', count: artists.length },
  ];

  return (
    <div className="space-y-7">
      <header className="relative overflow-hidden rounded-3xl border border-line card-grad p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-violet/25 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-4">
          {user?.avatar ? (
            <img src={user.avatar} alt="" className="h-16 w-16 rounded-full object-cover ring-2 ring-line" />
          ) : (
            <span className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-violet to-pink font-display text-xl font-bold text-ink">
              {(user?.name ?? 'A').slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <Badge>{user ? (user.role === 'admin' ? 'Administrator' : 'Listener') : 'Guest listener'}</Badge>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {user?.name ?? 'Your Library'}
            </h1>
            <p className="mt-1 text-sm text-fog">
              {lib.playlists.length} playlists · {fmtCount(lib.liked.length)} liked songs · {artists.length} artists
              {likedMinutes > 0 ? ` · ${Math.round(likedMinutes / 60000)} min saved` : ''}
            </p>
          </div>
          {user ? (
            <div className="flex gap-2">
              <Link
                to="/settings"
                className="rounded-full border border-line px-4 py-2 text-sm transition hover:border-violet/40"
              >
                Edit profile
              </Link>
              <Link
                to="/import"
                className="rounded-full bg-chalk px-4 py-2 text-sm font-semibold text-ink"
              >
                Import Spotify
              </Link>
            </div>
          ) : (
            <div className="flex gap-2">
              <Link to="/signup" className="rounded-full bg-chalk px-4 py-2 text-sm font-semibold text-ink">
                Create account
              </Link>
              <Link to="/login" className="rounded-full border border-line px-4 py-2 text-sm">
                Sign in
              </Link>
            </div>
          )}
        </div>
        {!user ? (
          <p className="relative mt-4 text-xs text-fog/80">
            You are listening as a guest — everything here is saved on this device. Create a free account to keep a
            profile and roll this library into it.
          </p>
        ) : null}
      </header>

      <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
        {tabs.map((entry) => (
          <button
            key={entry.value}
            type="button"
            onClick={() => setTab(entry.value)}
            className={
              entry.value === tab
                ? 'shrink-0 rounded-full bg-chalk px-4 py-1.5 text-xs font-semibold text-ink'
                : 'shrink-0 rounded-full border border-line px-4 py-1.5 text-xs text-fog transition hover:text-chalk'
            }
          >
            {entry.label}
            <span className="ml-1.5 opacity-60">{entry.count}</span>
          </button>
        ))}
      </div>

      {tab === 'playlists' ? (
        <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          <button
            type="button"
            onClick={() => createPlaylist()}
            className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/50 text-fog transition hover:border-violet/50 hover:text-chalk"
          >
            <Plus className="h-7 w-7" />
            <span className="text-sm">New playlist</span>
            <span className="text-[11px] text-fog/70">Unlimited, always free</span>
          </button>
          {lib.playlists.map((playlist) => (
            <PlaylistCard
              key={playlist.id}
              playlist={playlist}
              fluid
              onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
            />
          ))}
        </section>
      ) : null}

      {tab === 'playlists' && lib.playlists.length === 0 ? (
        <p className="text-sm text-fog">
          Your playlists live on this device. Create one, then add songs from any track menu.
        </p>
      ) : null}

      {tab === 'liked' ? (
        lib.liked.length === 0 ? (
          <Empty
            title="No liked songs yet"
            message="Tap the heart on any track and it lands here — free, unlimited and always available offline in this browser."
            action={
              <Link to="/discover" className="rounded-full border border-line px-4 py-2 text-sm">
                Find music
              </Link>
            }
          />
        ) : (
          <section>
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm text-fog">
                <Heart className="h-4 w-4 text-pink" /> {lib.liked.length} saved songs
              </div>
              <Link to="/liked" className="text-sm text-violet hover:underline">
                Open Liked Songs
              </Link>
            </div>
            <div className="space-y-0.5">
              {lib.liked.slice(0, 10).map((track, index) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  position={index}
                  onPlay={() => playTracks(lib.liked, index, 'Liked Songs')}
                />
              ))}
            </div>
          </section>
        )
      ) : null}

      {tab === 'albums' ? (
        <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {curated.map((playlist) => (
            <PlaylistCard
              key={playlist.id}
              playlist={playlist}
              fluid
              onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
            />
          ))}
        </section>
      ) : null}

      {tab === 'artists' ? (
        lib.following.length === 0 ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm text-fog">
              <ListMusic className="h-4 w-4" /> You are not following anyone yet — here are artists worth a follow.
            </p>
            <div className="flex flex-wrap gap-5">
              {artists.map((artist) => (
                <ArtistCard key={artist.id} artist={artist} />
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-5">
            {artists.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
