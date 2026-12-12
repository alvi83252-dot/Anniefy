import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Heart,
  ListPlus,
  Loader2,
  MonitorPlay,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { fmtBytes, fmtCount, fmtTime } from '../lib/format';
import { canDownload } from '../lib/offline';
import { useOffline } from '../store/offline';
import { toPathId } from '../lib/ids';
import { playNext, queueTrack } from '../lib/queue';
import { fullPlayerFor } from '../lib/fullPlayer';
import { sourceLabel } from '../lib/sources';
import type { Artist, Playlist, Track } from '../types';
import { useApp } from '../store/app';
import { useEmbed } from '../store/embed';
import { useFullStream } from '../store/fullStream';
import { usePlayer } from '../store/player';
import { YouTubeMatchPicker } from './matchPicker';
import { Badge, Cover, EqBars, LikeButton, Modal, PlayButton } from './ui';

const SWIPE_TRIGGER = 64;
const SWIPE_MAX = 112;

export function TrackRow({
  track,
  position,
  onPlay,
  showAlbum = true,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  track: Track;
  position: number;
  onPlay: () => void;
  showAlbum?: boolean;
  onRemove?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const isCurrent = usePlayer((state) => state.current?.id === track.id);
  const playing = usePlayer((state) => state.playing);
  // A platform-only song is looked up here before its 30-second clip plays.
  const resolving = useFullStream((state) => state.resolving === track.id);
  const [options, setOptions] = useState(false);
  const [dragX, setDragX] = useState(0);
  const gesture = useRef<{ x: number; y: number; horizontal: boolean } | null>(null);

  const resetSwipe = () => {
    gesture.current = null;
    setDragX(0);
  };

  // Swipe a row to the right to queue it — the phone gesture Spotify teaches.
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') return;
    gesture.current = { x: event.clientX, y: event.clientY, horizontal: false };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = gesture.current;
    if (!origin) return;
    const deltaX = event.clientX - origin.x;
    const deltaY = event.clientY - origin.y;
    if (!origin.horizontal) {
      if (Math.abs(deltaX) < 14 || Math.abs(deltaX) < Math.abs(deltaY)) return;
      origin.horizontal = true;
    }
    setDragX(Math.max(0, Math.min(SWIPE_MAX, deltaX)));
  };

  const onPointerUp = () => {
    if (dragX >= SWIPE_TRIGGER) queueTrack(track);
    resetSwipe();
  };

  return (
    <>
      <div className="relative overflow-hidden rounded-xl">
        <div
          className="pointer-events-none absolute inset-y-0 left-0 flex items-center gap-2 pl-3 text-xs font-medium text-mint"
          style={{ opacity: Math.min(1, dragX / 48) }}
          aria-hidden
        >
          <ListPlus className="h-4 w-4" /> Add to queue
        </div>
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={resetSwipe}
          style={{
            transform: dragX ? `translate3d(${dragX}px, 0, 0)` : undefined,
            transition: dragX ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            touchAction: 'pan-y',
          }}
          className={cn(
            'group relative flex items-center gap-2 rounded-xl px-1.5 py-2 transition-colors hover:bg-raised/70 sm:gap-3 sm:px-2',
            isCurrent && 'bg-raised/50',
            dragX > 0 && 'bg-ink-2',
          )}
        >
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${track.title} by ${track.artist}`}
            className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-fog"
          >
            <span
              className={cn(
                'text-xs tabular-nums transition group-hover:opacity-0',
                (isCurrent || resolving) && 'opacity-0',
              )}
            >
              {position + 1}
            </span>
            {resolving ? (
              <Loader2 className="absolute h-4 w-4 animate-spin text-chalk" />
            ) : isCurrent ? (
              playing ? (
                <EqBars className="absolute" />
              ) : (
                <Pause className="absolute h-3.5 w-3.5 fill-chalk text-chalk" />
              )
            ) : (
              <Play className="absolute h-4 w-4 fill-chalk text-chalk opacity-0 transition group-hover:opacity-100" />
            )}
          </button>

          <Cover src={track.art} alt={track.title} className="h-10 w-10 sm:h-11 sm:w-11" rounded="rounded-lg" />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className={cn('truncate text-sm font-medium', isCurrent ? 'text-mint' : 'text-chalk')}>
                {track.title}
              </p>
              {track.streamKind === 'preview' || !track.playable ? (
                <span className="hidden shrink-0 sm:inline-flex">
                  {track.streamKind === 'preview' ? (
                    <Badge tone="violet">
                      <ExternalLink className="h-3 w-3" /> Preview · {sourceLabel(track)}
                    </Badge>
                  ) : track.youtube ? (
                    <Badge tone="mint">
                      <ExternalLink className="h-3 w-3" /> YouTube · full song
                    </Badge>
                  ) : track.source === 'spotify' ? (
                    <Badge tone="pink">
                      <X className="h-3 w-3" /> No YouTube match
                    </Badge>
                  ) : (
                    <Badge>
                      <ExternalLink className="h-3 w-3" /> {sourceLabel(track)}
                    </Badge>
                  )}
                </span>
              ) : null}
            </div>
            <p className="truncate text-xs text-fog">
              {track.artistId ? (
                <Link to={`/artist/${encodeURIComponent(track.artistId)}`} className="hover:text-chalk hover:underline">
                  {track.artist}
                </Link>
              ) : (
                track.artist
              )}
            </p>
          </div>

          {showAlbum && track.album ? (
            <p className="hidden w-40 shrink-0 truncate text-xs text-fog xl:block">
              {track.albumId ? (
                <Link to={`/album/${toPathId(track.albumId)}`} className="hover:text-chalk hover:underline">
                  {track.album}
                </Link>
              ) : (
                track.album
              )}
            </p>
          ) : null}

          {onMoveUp || onMoveDown || onRemove ? (
            <div className="flex shrink-0 items-center gap-0.5">
              {onMoveDown ? (
                <button
                  type="button"
                  onClick={onMoveDown}
                  aria-label="Move down"
                  className="grid h-8 w-8 place-items-center rounded-full text-fog hover:text-chalk"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              ) : null}
              {onMoveUp ? (
                <button
                  type="button"
                  onClick={onMoveUp}
                  aria-label="Move up"
                  className="grid h-8 w-8 place-items-center rounded-full text-fog hover:text-chalk"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              ) : null}
              {onRemove ? (
                <button
                  type="button"
                  onClick={onRemove}
                  aria-label="Remove from playlist"
                  className="grid h-8 w-8 place-items-center rounded-full text-fog hover:text-pink"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}

          <LikeButton track={track} />
          <span className="hidden w-12 shrink-0 text-right text-xs tabular-nums text-fog sm:block">
            {track.durationMs ? fmtTime(track.durationMs) : '—'}
          </span>
          <button
            type="button"
            onClick={() => setOptions(true)}
            aria-label={`More options for ${track.title}`}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-fog transition hover:text-chalk"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>
      <TrackOptions track={track} open={options} onClose={() => setOptions(false)} />
    </>
  );
}

export function TrackOptions({ track, open, onClose }: { track: Track; open: boolean; onClose: () => void }) {
  const playlists = useApp((state) => state.lib.playlists);
  const liked = useApp((state) => state.lib.liked.some((entry) => entry.id === track.id));
  const toggleLike = useApp((state) => state.toggleLike);
  const addTracks = useApp((state) => state.addTracksToPlaylist);
  const createPlaylist = useApp((state) => state.createPlaylist);
  const notify = useApp((state) => state.notify);
  const [matcher, setMatcher] = useState(false);
  const downloaded = useOffline((state) => state.entries[track.id]);
  const saving = useOffline((state) => state.progress[track.id]);
  const saveOffline = useOffline((state) => state.save);
  const removeDownload = useOffline((state) => state.remove);

  const external = track.permalink ?? track.externalUrl;
  const shareUrl = track.permalink ?? track.externalUrl ?? window.location.href;

  return (
    <>
    <Modal open={open} onClose={onClose} title={track.title}>
      <div className="flex gap-4">
        <Cover src={track.art} alt={track.title} className="h-20 w-20" rounded="rounded-xl" />
        <div className="min-w-0">
          <p className="truncate font-medium">{track.title}</p>
          <p className="truncate text-sm text-fog">{track.artist}</p>
          {track.album ? <p className="mt-1 truncate text-xs text-fog">{track.album}</p> : null}
          <p className="mt-2 text-[11px] text-fog">{track.license ?? 'Artist-uploaded'}</p>
          {track.streamKind === 'preview' ? (
            <p className="mt-1 text-[11px] text-pink">
              Preview clip — the full song is not available here.
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-5 space-y-1">
        <button
          type="button"
          onClick={() => {
            queueTrack(track);
            onClose();
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
        >
          <ListPlus className="h-4 w-4 text-mint" /> Add to queue
        </button>
        <button
          type="button"
          onClick={() => {
            playNext(track);
            onClose();
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
        >
          <Play className="h-4 w-4 text-fog" /> Play next
        </button>
        {canDownload(track) ? (
          downloaded ? (
            <button
              type="button"
              onClick={() => {
                void removeDownload(track.id);
                notify('Download removed from this device');
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
            >
              <CheckCircle2 className="h-4 w-4 text-mint" /> Saved · {fmtBytes(downloaded.bytes)} — remove from device
            </button>
          ) : (
            <button
              type="button"
              disabled={typeof saving === 'number'}
              onClick={() => {
                void saveOffline(track);
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised disabled:opacity-70"
            >
              {typeof saving === 'number' ? (
                <Loader2 className="h-4 w-4 animate-spin text-fog" />
              ) : (
                <Download className="h-4 w-4 text-fog" />
              )}
              {typeof saving === 'number'
                ? `Saving… ${Math.round(saving * 100)}%`
                : 'Download for offline'}
            </button>
          )
        ) : (
          <p className="px-3 py-1.5 text-[11px] leading-relaxed text-fog">
            {sourceLabel(track)} streams this from its own player, so it stays online — Anniefy never copies another
            platform’s audio.
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            toggleLike(track);
            onClose();
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
        >
          <Heart className={cn('h-4 w-4', liked ? 'fill-pink text-pink' : 'text-fog')} />
          {liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
        </button>
        {external ? (
          <a
            href={external}
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
          >
            <ExternalLink className="h-4 w-4 text-fog" />
            {track.source === 'local' ? 'Open source link' : `Open in ${sourceLabel(track)}`}
          </a>
        ) : null}
        {track.source === 'spotify' || track.youtube || track.matchNote ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              setMatcher(true);
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
          >
            <MonitorPlay className="h-4 w-4 text-mint" />
            {track.youtube ? 'Change YouTube match' : 'Find a YouTube match'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(shareUrl);
            notify('Link copied');
            onClose();
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-raised"
        >
          <Copy className="h-4 w-4 text-fog" /> Copy link
        </button>
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide text-fog">Add to playlist</p>
          <span className="text-[11px] text-fog">{playlists.length}</span>
        </div>
        <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              onClick={() => {
                addTracks(playlist.id, [track]);
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-raised"
            >
              <Cover src={playlist.cover} alt={playlist.name} className="h-9 w-9" rounded="rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{playlist.name}</span>
                <span className="block text-xs text-fog">{playlist.tracks.length} tracks</span>
              </span>
              <Plus className="h-4 w-4 text-fog" />
            </button>
          ))}
          {playlists.length === 0 ? (
            <p className="px-2 py-2 text-xs text-fog">No playlists yet — make one below.</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            createPlaylist(undefined, [track]);
            notify('New playlist created');
            onClose();
          }}
          className="mt-2 flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left text-sm transition hover:border-violet/40 hover:bg-raised"
        >
          <Plus className="h-4 w-4 text-violet" /> New playlist
        </button>
      </div>
    </Modal>
      <YouTubeMatchPicker track={track} open={matcher} onClose={() => setMatcher(false)} />
    </>
  );
}

export function TrackCard({ track, onPlay, fluid = false }: { track: Track; onPlay: () => void; fluid?: boolean }) {
  const isCurrent = usePlayer((state) => state.current?.id === track.id);
  const playing = usePlayer((state) => state.playing);

  return (
    <div className={cn('group', fluid ? 'w-full' : 'w-40 shrink-0 snap-start sm:w-44', isCurrent && 'text-mint')}>
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-raised shadow-lg shadow-black/20">
        <Cover src={track.art} alt={track.title} className="h-full w-full" rounded="rounded-2xl" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/10 to-transparent opacity-0 transition group-hover:opacity-100" />
        <PlayButton
          size="sm"
          onClick={onPlay}
          playing={isCurrent && playing}
          label={isCurrent && playing ? `Pause ${track.title}` : `Play ${track.title}`}
          className="absolute bottom-3 right-3 translate-y-2 opacity-0 transition duration-200 group-hover:translate-y-0 group-hover:opacity-100"
        />
        {isCurrent ? <span className="absolute left-3 top-3 rounded-full bg-ink/70 p-1.5"><EqBars /></span> : null}
      </div>
      <p className={cn('mt-2 truncate text-sm font-medium', isCurrent ? 'text-mint' : 'text-chalk')}>{track.title}</p>
      <p className="truncate text-xs text-fog">{track.artist}</p>
    </div>
  );
}

export function PlaylistCard({
  playlist,
  onPlay,
  fluid = false,
}: {
  playlist: Playlist;
  onPlay?: () => void;
  fluid?: boolean;
}) {
  const href = `/playlist/${toPathId(playlist.id)}`;
  return (
    <div className={cn('group', fluid ? 'w-full' : 'w-40 shrink-0 snap-start sm:w-44')}>
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-raised shadow-lg shadow-black/20">
        <Link to={href} aria-label={playlist.name} className="block h-full w-full">
          <Cover src={playlist.cover} alt={playlist.name} className="h-full w-full" rounded="rounded-2xl" />
        </Link>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/10 to-transparent opacity-0 transition group-hover:opacity-100" />
        {onPlay ? (
          <PlayButton
            size="sm"
            onClick={onPlay}
            label={`Play ${playlist.name}`}
            className="absolute bottom-3 right-3 translate-y-2 opacity-0 transition duration-200 group-hover:translate-y-0 group-hover:opacity-100"
          />
        ) : null}
      </div>
      <Link to={href} className="mt-2 block truncate text-sm font-medium hover:underline">
        {playlist.name}
      </Link>
      <p className="truncate text-xs text-fog">{playlist.provider}</p>
    </div>
  );
}

export function ArtistCard({ artist }: { artist: Artist }) {
  return (
    <Link
      to={`/artist/${toPathId(artist.id)}`}
      className="group w-36 shrink-0 snap-start text-center sm:w-40"
    >
      <div className="relative mx-auto aspect-square w-full overflow-hidden rounded-full bg-raised shadow-lg shadow-black/20">
        <Cover src={artist.avatar} alt={artist.name} className="h-full w-full" rounded="rounded-full" />
      </div>
      <p className="mt-2 truncate text-sm font-medium group-hover:underline">{artist.name}</p>
      <p className="truncate text-xs text-fog">{fmtCount(artist.followers)} followers</p>
    </Link>
  );
}

export function PlayAllButtons({
  tracks,
  context,
  onShuffle,
}: {
  tracks: Track[];
  context: string;
  onShuffle?: () => void;
}) {
  const playQueue = usePlayer((state) => state.playQueue);
  const playing = usePlayer((state) => state.playing);
  const current = usePlayer((state) => state.current);
  const recordPlay = useApp((state) => state.recordPlay);
  const openEmbed = useEmbed((state) => state.open);
  const playable = tracks.filter((track) => track.playable);

  const isThisContext = usePlayer((state) => state.context === context);
  if (playable.length === 0) {
    // A release with nothing Anniefy may stream still plays in full: its own
    // platform has the licence, so send the listener straight there.
    const first = tracks[0];
    const target = first ? fullPlayerFor(first) : null;
    if (!first || !target) return <span className="text-sm text-fog">Nothing here to play yet</span>;
    return (
      <button
        type="button"
        onClick={() => openEmbed(first)}
        className="inline-flex h-14 items-center gap-2 rounded-full bg-chalk px-6 text-sm font-semibold text-ink transition hover:scale-[1.02]"
      >
        <Play className="h-4 w-4 fill-ink" /> Play in {target.provider}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <PlayButton
        size="lg"
        playing={Boolean(isThisContext && playing && current)}
        onClick={() => {
          if (recordPlay && playable[0]) recordPlay(playable[0]);
          // Every track is queued, including the ones only their own platform
          // can stream: those are played there when they come up.
          playQueue(tracks, 0, context);
        }}
        label={`Play ${context}`}
      />
      {onShuffle ? (
        <button
          type="button"
          onClick={onShuffle}
          className="grid h-11 w-11 place-items-center rounded-full border border-line text-fog transition hover:border-mint/40 hover:text-mint"
          aria-label="Shuffle play"
          title="Shuffle play"
        >
          <Play className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
