import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, ExternalLink, Shuffle } from 'lucide-react';
import { artistPage } from '../lib/catalog';
import { fmtCount } from '../lib/format';
import { fromPathId } from '../lib/ids';
import { useApp } from '../store/app';
import { usePlayer } from '../store/player';
import { usePlayTracks } from '../lib/usePlay';
import { PlaylistCard, TrackRow } from '../components/rows';
import { Badge, Cover, Empty, PlayButton, RowsSkeleton } from '../components/ui';
import type { Artist, Playlist, Track } from '../types';

export function ArtistPage() {
  const { id = '' } = useParams();
  const artistId = fromPathId(id);
  const [artist, setArtist] = useState<Artist | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [albums, setAlbums] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);

  const following = useApp((state) => state.lib.following.some((entry) => entry.id === artistId));
  const toggleFollow = useApp((state) => state.toggleFollow);
  const playTracks = usePlayTracks();
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);
  const shuffle = usePlayer((state) => state.shuffle);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    artistPage(artistId)
      .then((value) => {
        if (!alive) return;
        setArtist(value.artist);
        setTracks(value.tracks);
        setAlbums(value.albums);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [artistId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-52 animate-pulse rounded-3xl bg-raised" />
        <RowsSkeleton count={6} />
      </div>
    );
  }

  if (!artist && tracks.length === 0) {
    return (
      <Empty
        title="Artist not found"
        message="This profile may have been deactivated by its owner. Try searching for another independent artist."
        action={
          <Link to="/search" className="rounded-full border border-line px-4 py-2 text-sm">
            Search artists
          </Link>
        }
      />
    );
  }

  const name = artist?.name ?? tracks[0]?.artist ?? 'Artist';
  const avatar = artist?.avatar ?? tracks[0]?.art ?? null;

  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-3xl border border-line">
        <div className="relative h-40 w-full overflow-hidden bg-raised sm:h-56">
          <Cover src={artist?.cover ?? avatar} alt="" className="h-full w-full" rounded="rounded-none" />
          <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/40 to-transparent" />
        </div>
        <div className="relative -mt-14 flex flex-col gap-4 px-5 pb-6 sm:-mt-16 sm:flex-row sm:items-end sm:px-7">
          <Cover
            src={avatar}
            alt={name}
            className="h-28 w-28 rounded-full ring-4 ring-ink sm:h-32 sm:w-32"
            rounded="rounded-full"
          />
          <div className="min-w-0 flex-1">
            <Badge tone="violet">
              <BadgeCheck className="h-3 w-3" /> Independent artist
            </Badge>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-5xl">{name}</h1>
            <p className="mt-1 text-sm text-fog">
              {fmtCount(artist?.followers ?? 0)} followers · {fmtCount(artist?.trackCount ?? tracks.length)} tracks
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (artist) toggleFollow(artist);
              }}
              className={
                following
                  ? 'rounded-full border border-mint/40 bg-mint/10 px-4 py-2 text-sm font-medium text-mint'
                  : 'rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink'
              }
            >
              {following ? 'Following' : 'Follow'}
            </button>
            {artist?.permalink ? (
              <a
                href={artist.permalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:text-chalk"
              >
                <ExternalLink className="h-4 w-4" /> Profile
              </a>
            ) : null}
          </div>
        </div>
      </header>

      {tracks.length > 0 ? (
        <section>
          <div className="mb-4 flex items-end justify-between gap-4">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Popular tracks</h2>
            <div className="flex items-center gap-2">
              <PlayButton onClick={() => playTracks(tracks, 0, name)} label={`Play ${name}`} />
              <button
                type="button"
                onClick={() => {
                  if (!shuffle) toggleShuffle();
                  playTracks(tracks, 0, name);
                }}
                aria-label="Shuffle artist"
                className="grid h-10 w-10 place-items-center rounded-full border border-line text-fog transition hover:border-mint/40 hover:text-mint"
              >
                <Shuffle className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="space-y-0.5">
            {tracks.slice(0, 10).map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                position={index}
                showAlbum={false}
                onPlay={() => playTracks(tracks, index, name)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {albums.length > 0 ? (
        <section>
          <h2 className="mb-4 text-xl font-semibold tracking-tight sm:text-2xl">Releases</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {albums.map((album) => (
              <PlaylistCard
                key={album.id}
                playlist={album}
                fluid
                onPlay={() => playTracks(album.tracks, 0, album.name)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {artist?.bio ? (
        <section className="rounded-2xl border border-line bg-surface/60 p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-fog">About</h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-fog">{artist.bio}</p>
        </section>
      ) : null}
    </div>
  );
}
