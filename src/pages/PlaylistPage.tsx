import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, Pencil, Share2, Shuffle, Trash2 } from 'lucide-react';
import { fmtLong } from '../lib/format';
import { fromPathId, toPathId } from '../lib/ids';
import { findPlaylist } from '../lib/system';
import { useApp } from '../store/app';
import { usePlayer } from '../store/player';
import { usePlayTracks } from '../lib/usePlay';
import { TrackRow } from '../components/rows';
import { SpotifyPlaylistEmbed } from '../components/spotifyEmbed';
import { Badge, Cover, Empty, Modal, PlayButton } from '../components/ui';

export function PlaylistPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const lib = useApp((state) => state.lib);
  const playlistId = fromPathId(id);
  const playlist = useMemo(() => findPlaylist(playlistId, lib), [playlistId, lib]);
  const updatePlaylist = useApp((state) => state.updatePlaylist);
  const deletePlaylist = useApp((state) => state.deletePlaylist);
  const removeTrack = useApp((state) => state.removeTrackFromPlaylist);
  const reorder = useApp((state) => state.reorderPlaylist);
  const notify = useApp((state) => state.notify);
  const playTracks = usePlayTracks();
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);
  const shuffle = usePlayer((state) => state.shuffle);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [cover, setCover] = useState('');
  const [isPublic, setIsPublic] = useState(false);

  if (!playlist) {
    return (
      <Empty
        title="Playlist not found"
        message="It may have been deleted, or it lives on another device. Your own playlists are stored in this browser."
        action={
          <Link to="/library" className="rounded-full border border-line px-4 py-2 text-sm">
            Back to your library
          </Link>
        }
      />
    );
  }

  const playable = playlist.tracks.filter((track) => track.playable);
  const linkedOnly = playlist.tracks.length === 0;
  const totalMs = playlist.tracks.reduce((sum, track) => sum + track.durationMs, 0);
  const editable = playlist.kind === 'user';

  const openEditor = () => {
    setName(playlist.name);
    setDescription(playlist.description);
    setCover(playlist.cover ?? '');
    setIsPublic(playlist.isPublic);
    setEditing(true);
  };

  const share = () => {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}playlist/${toPathId(playlist.id)}`;
    void navigator.clipboard?.writeText(url);
    notify('Playlist link copied');
  };

  return (
    <div className="space-y-7">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end">
        <Cover
          src={playlist.cover}
          alt={playlist.name}
          className="h-44 w-44 self-center shadow-2xl shadow-black/50 sm:h-52 sm:w-52 sm:self-auto"
          rounded="rounded-2xl"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={playlist.kind === 'imported' ? 'violet' : 'mint'}>
              {playlist.kind === 'user' ? 'Your playlist' : playlist.kind === 'imported' ? 'Spotify import' : 'Catalogue'}
            </Badge>
            <Badge>{playlist.isPublic ? 'Public' : 'Private'}</Badge>
            {playlist.kind === 'imported' && playlist.tracks.length > 0 ? (
              <Badge tone="mint">All {playlist.tracks.length} play here</Badge>
            ) : null}
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            {playlist.name}
          </h1>
          {playlist.description ? (
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">{playlist.description}</p>
          ) : null}
          <p className="mt-2 text-xs text-fog">
            {playlist.provider} · {playlist.tracks.length} tracks · {fmtLong(totalMs)}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {linkedOnly ? (
              <a
                href="#playlist-player"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink shadow-lg shadow-violet/25"
              >
                Play inside Anniefy
              </a>
            ) : (
              <PlayButton
                size="lg"
                onClick={() => playTracks(playable.length > 0 ? playable : playlist.tracks, 0, playlist.name)}
                label={`Play ${playlist.name}`}
              />
            )}
            {linkedOnly ? null : (
              <button
                type="button"
                onClick={() => {
                  if (!shuffle) toggleShuffle();
                  playTracks(playable.length > 0 ? playable : playlist.tracks, 0, playlist.name);
                }}
                className="grid h-11 w-11 place-items-center rounded-full border border-line text-fog transition hover:border-mint/40 hover:text-mint"
                aria-label="Shuffle play"
                title="Shuffle play"
              >
                <Shuffle className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={share}
              className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:text-chalk"
            >
              <Share2 className="h-4 w-4" /> Share
            </button>
            {editable ? (
              <>
                <button
                  type="button"
                  onClick={openEditor}
                  className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:text-chalk"
                >
                  <Pencil className="h-4 w-4" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete “${playlist.name}”? This cannot be undone.`)) {
                      deletePlaylist(playlist.id);
                      navigate('/library');
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:border-pink/40 hover:text-pink"
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              </>
            ) : null}
            {playlist.externalUrl ? (
              <a
                href={playlist.externalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 text-sm text-fog transition hover:text-chalk"
              >
                <ExternalLink className="h-4 w-4" /> Open original
              </a>
            ) : null}
          </div>

          {playlist.kind === 'imported' && playlist.tracks.length > 0 ? (
            <p className="mt-4 max-w-2xl rounded-xl border border-line bg-surface/70 px-3 py-2 text-[11px] leading-relaxed text-fog">
              Imported metadata from Spotify. {playable.length} of {playlist.tracks.length} tracks stream in full
              from independent uploads, and the other {playlist.tracks.length - playable.length} play in full through
              Spotify's official player — every song is audible. Anniefy never re-hosts or streams Spotify's audio
              itself.
            </p>
          ) : null}
          {playlist.kind === 'audius' ? (
            <p className="mt-4 max-w-2xl text-[11px] leading-relaxed text-fog/80">
              Curated on Anniefy from artist uploads on Audius. Rights stay with each artist.
            </p>
          ) : null}
        </div>
      </header>

      {playlist.kind === 'imported' ? <SpotifyPlaylistEmbed playlist={playlist} /> : null}

      {playlist.tracks.length === 0 && playlist.kind !== 'imported' ? (
        <Empty
          title="This playlist is empty"
          message="Search the catalogue and use the track menu to add songs. You can add as many as you like."
          action={
            <Link to="/search" className="rounded-full bg-chalk px-5 py-2.5 text-sm font-semibold text-ink">
              Find songs
            </Link>
          }
        />
      ) : (
        <section className="space-y-0.5">
          {playlist.tracks.map((track, index) => (
            <TrackRow
              key={`${track.id}-${index}`}
              track={track}
              position={index}
              onPlay={() => playTracks(playlist.tracks, index, playlist.name)}
              onRemove={editable ? () => removeTrack(playlist.id, track.id) : undefined}
              onMoveUp={editable && index > 0 ? () => reorder(playlist.id, index, index - 1) : undefined}
              onMoveDown={
                editable && index < playlist.tracks.length - 1 ? () => reorder(playlist.id, index, index + 1) : undefined
              }
            />
          ))}
        </section>
      )}

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit playlist">
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-fog">Name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-fog">Description</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              maxLength={400}
              className="w-full rounded-xl border border-line bg-ink px-3 py-2 text-sm outline-none focus:border-violet/50"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-fog">Cover image URL</span>
            <input
              value={cover}
              onChange={(event) => setCover(event.target.value)}
              placeholder="https://…"
              className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-line bg-ink px-3 py-2.5">
            <span>
              <span className="block text-sm">Public playlist</span>
              <span className="block text-xs text-fog">Anyone with the link can open it</span>
            </span>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(event) => setIsPublic(event.target.checked)}
              className="h-5 w-9 appearance-none rounded-full border border-line bg-raised transition checked:bg-mint"
            />
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-full border border-line px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                updatePlaylist(playlist.id, {
                  name,
                  description,
                  isPublic,
                  cover: cover.trim() ? cover.trim() : null,
                });
                setEditing(false);
              }}
              className="rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink"
            >
              Save
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
