import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Disc3, ExternalLink, Shuffle } from 'lucide-react';
import { albumPage } from '../lib/catalog';
import { fmtLong } from '../lib/format';
import { fromPathId } from '../lib/ids';
import { usePlayTracks } from '../lib/usePlay';
import { useFullStream } from '../store/fullStream';
import { usePlayer } from '../store/player';
import { TrackRow } from '../components/rows';
import { Badge, Cover, Empty, RowsSkeleton, PlayButton } from '../components/ui';
import type { Playlist } from '../types';

export function AlbumPage() {
  const { id = '' } = useParams();
  const albumId = fromPathId(id);
  const [album, setAlbum] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(true);
  const playTracks = usePlayTracks();
  const playRelease = useFullStream((state) => state.playRelease);
  const shuffle = usePlayer((state) => state.shuffle);
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    albumPage(albumId)
      .then((value) => {
        if (alive) setAlbum(value);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [albumId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-44 w-44 animate-pulse rounded-2xl bg-raised" />
        <RowsSkeleton count={6} />
      </div>
    );
  }

  if (!album) {
    return (
      <Empty
        title="Release not found"
        message="This release may have been removed by its artist. Try the catalogue shelves on Discover."
        action={
          <Link to="/albums" className="rounded-full border border-line px-4 py-2 text-sm">
            Back to albums
          </Link>
        }
      />
    );
  }

  const totalMs = album.tracks.reduce((sum, track) => sum + track.durationMs, 0);

  return (
    <div className="space-y-7">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end">
        <Cover
          src={album.cover}
          alt={album.name}
          className="h-44 w-44 self-center shadow-2xl shadow-black/50 sm:h-52 sm:w-52 sm:self-auto"
          rounded="rounded-2xl"
        />
        <div className="min-w-0">
          <Badge tone="mint">
            <Disc3 className="h-3 w-3" /> Release
          </Badge>
          <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            {album.name}
          </h1>
          <p className="mt-2 text-sm text-fog">{album.provider}</p>
          <p className="mt-1 text-xs text-fog">
            {album.tracks.length} tracks · {fmtLong(totalMs)}
          </p>
          <div className="mt-5 flex items-center gap-3">
            <PlayButton
              size="lg"
              onClick={() => void playRelease(album.tracks, album.name, album)}
              label={`Play ${album.name}`}
            />
            <button
              type="button"
              onClick={() => {
                if (!shuffle) toggleShuffle();
                playTracks(album.tracks, 0, album.name);
              }}
              aria-label="Shuffle release"
              className="grid h-11 w-11 place-items-center rounded-full border border-line text-fog transition hover:border-mint/40 hover:text-mint"
            >
              <Shuffle className="h-4 w-4" />
            </button>
            {album.externalUrl ? (
              <a
                href={album.externalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 text-sm text-fog transition hover:text-chalk"
              >
                <ExternalLink className="h-4 w-4" /> Source
              </a>
            ) : null}
          </div>
        </div>
      </header>

      {album.description ? (
        <p className="max-w-3xl text-sm leading-relaxed text-fog">{album.description}</p>
      ) : null}

      <section className="space-y-0.5">
        {album.tracks.map((track, index) => (
          <TrackRow
            key={`${track.id}-${index}`}
            track={track}
            position={index}
            onPlay={() => playTracks(album.tracks, index, album.name)}
          />
        ))}
      </section>

      <p className="text-[11px] leading-relaxed text-fog/70">
        Released by independent artists. If you enjoy it, follow the artist and open the original upload to support them.
      </p>
    </div>
  );
}
