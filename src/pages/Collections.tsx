import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Disc3, Users } from 'lucide-react';
import { SEED } from '../lib/catalog';
import { curatedPlaylists } from '../lib/system';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { ArtistCard, PlaylistCard } from '../components/rows';
import { Empty } from '../components/ui';

export function AlbumsPage() {
  const playTracks = usePlayTracks();
  const albums = useMemo(() => curatedPlaylists(), []);
  const shown = albums.filter((playlist) => playlist.tracks.length > 0);

  return (
    <div className="space-y-6">
      <header>
        <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-mint">
          <Disc3 className="h-3.5 w-3.5" /> Releases
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">Albums</h1>
        <p className="mt-2 max-w-xl text-sm text-fog">
          Albums, EPs and compilations from independent artists, plus your imported Spotify playlist.
        </p>
      </header>

      {shown.length === 0 ? (
        <Empty
          title="No releases loaded"
          message="The album shelf is built from the bundled catalogue. Refresh the page if it stays empty."
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((playlist) => (
            <PlaylistCard
              key={playlist.id}
              playlist={playlist}
              fluid
              onPlay={() => playTracks(playlist.tracks, 0, playlist.name)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ArtistsPage() {
  const lib = useApp((state) => state.lib);
  const followed = lib.following;
  const others = SEED.artists.filter((artist) => !followed.some((entry) => entry.id === artist.id));

  return (
    <div className="space-y-8">
      <header>
        <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-mint">
          <Users className="h-3.5 w-3.5" /> People
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">Artists</h1>
        <p className="mt-2 max-w-xl text-sm text-fog">
          Follow independent artists to keep them close. Follows stay on this device.
        </p>
      </header>

      {followed.length > 0 ? (
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-fog">Following</h2>
          <div className="flex flex-wrap gap-5">
            {followed.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        </section>
      ) : (
        <Empty
          title="You are not following anyone yet"
          message="Open any artist page and tap Follow. Their page and releases stay one tap away."
          action={
            <Link to="/discover" className="rounded-full border border-line px-4 py-2 text-sm">
              Find an artist
            </Link>
          }
        />
      )}

      {others.length > 0 ? (
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-fog">Independent artists to explore</h2>
          <div className="flex flex-wrap gap-5">
            {others.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
