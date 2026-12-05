import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ExternalLink, Pencil, Plus, Share2, Shuffle, Trash2 } from 'lucide-react';
import type { Playlist } from '../types';
import { randomId } from '../lib/auth';
import { GUEST_ID } from '../lib/db';
import { fmtLong } from '../lib/format';
import { decodePlaylistShare, encodePlaylistShare, playlistShareUrl } from '../lib/share';
import { fromPathId, toPathId } from '../lib/ids';
import { findPlaylist } from '../lib/system';
import { releasePlayerFor } from '../lib/fullPlayer';
import { useApp } from '../store/app';
import { useEmbed } from '../store/embed';
import { useFullStream } from '../store/fullStream';
import { usePlayer } from '../store/player';
import { usePlayTracks } from '../lib/usePlay';
import { TrackRow } from '../components/rows';
import { PlaylistEmbed } from '../components/embedPlayer';
import { Badge, Cover, Empty, Modal, PlayButton } from '../components/ui';

export function PlaylistPage() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const lib = useApp((state) => state.lib);
  const playlistId = fromPathId(id);
  const owned = useMemo(() => findPlaylist(playlistId, lib), [playlistId, lib]);
  const [shared, setShared] = useState<Playlist | null>(null);
  const [decoding, setDecoding] = useState(false);
  const shareValue = search.get('d');
  const updatePlaylist = useApp((state) => state.updatePlaylist);
  const deletePlaylist = useApp((state) => state.deletePlaylist);
  const saveImportedPlaylist = useApp((state) => state.saveImportedPlaylist);
  const user = useApp((state) => state.user);
  const removeTrack = useApp((state) => state.removeTrackFromPlaylist);
  const reorder = useApp((state) => state.reorderPlaylist);
  const notify = useApp((state) => state.notify);
  const playTracks = usePlayTracks();
  const playRelease = useFullStream((state) => state.playRelease);
  const showRelease = useEmbed((state) => state.showRelease);
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);
  const shuffle = usePlayer((state) => state.shuffle);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [cover, setCover] = useState('');
  const [isPublic, setIsPublic] = useState(false);

  // A shared link carries the playlist itself, so it opens on any device.
  useEffect(() => {
    if (!shareValue) {
      setShared(null);
      return;
    }
    let alive = true;
    setDecoding(true);
    decodePlaylistShare(shareValue)
      .then((result) => {
        if (!alive) return;
        setShared(result);
        setDecoding(false);
      })
      .catch(() => {
        if (!alive) return;
        setShared(null);
        setDecoding(false);
      });
    return () => {
      alive = false;
    };
  }, [shareValue]);

  const playlist = owned ?? shared;

  if (!playlist) {
    return (
      <Empty
        title={decoding ? 'Opening the shared playlist…' : 'Playlist not found'}
        message={
          decoding
            ? 'Unpacking the link you opened.'
            : 'This link carried no playlist, or the playlist was deleted. Share it again from the playlist page.'
        }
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
  const releaseTarget = releasePlayerFor(playlist);
  // A YouTube import already plays every song in full in YouTube's player, so
  // "play all" hands the whole playlist to that player instead of a queue.
  const fromYouTube = playlist.id.startsWith('youtube:');
  const totalMs = playlist.tracks.reduce((sum, track) => sum + track.durationMs, 0);
  const editable = Boolean(owned) && playlist.kind === 'user';
  const sharedOnly = Boolean(shared) && !owned;

  const openEditor = () => {
    setName(playlist.name);
    setDescription(playlist.description);
    setCover(playlist.cover ?? '');
    setIsPublic(playlist.isPublic);
    setEditing(true);
  };

  const share = async () => {
    const value = await encodePlaylistShare(playlist);
    const url = playlistShareUrl(playlist, value);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: playlist.name, text: `Listen to ${playlist.name} on Anniefy`, url });
        return;
      } catch {
        // The sheet was dismissed; fall back to the clipboard below.
      }
    }
    try {
      await navigator.clipboard?.writeText(url);
      notify('Playlist link copied');
    } catch {
      notify('Could not copy the link — try again from the share sheet.');
    }
  };

  const saveShared = () => {
    if (!playlist) return;
    const copy: Playlist = {
      ...playlist,
      id: randomId('pl_'),
      ownerId: user?.id ?? GUEST_ID,
      kind: 'user',
      provider: 'Shared with you',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    saveImportedPlaylist(copy);
    navigate(`/playlist/${toPathId(copy.id)}`, { replace: true });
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
              {playlist.kind === 'user'
                ? 'Your playlist'
                : playlist.kind === 'imported'
                  ? fromYouTube
                    ? 'YouTube import'
                    : 'Spotify import'
                  : 'Catalogue'}
            </Badge>
            <Badge>{playlist.isPublic ? 'Public' : 'Private'}</Badge>
            {sharedOnly ? <Badge tone="violet">Shared with you</Badge> : null}
            {playlist.kind === 'imported' && playlist.tracks.length > 0 ? (
              <Badge tone="mint">
                {fromYouTube
                  ? `All ${playlist.tracks.length} play in full`
                  : playable.length === playlist.tracks.length
                    ? `All ${playlist.tracks.length} play here`
                    : `${playable.length} of ${playlist.tracks.length} play here`}
              </Badge>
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
            {linkedOnly || fromYouTube ? (
              <a
                href="#playlist-player"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink shadow-lg shadow-violet/25"
              >
                {fromYouTube ? `Play all ${playlist.tracks.length} in YouTube` : 'Play inside Anniefy'}
              </a>
            ) : (
              <PlayButton
                size="lg"
                onClick={() => {
                  // Nothing in the import streams here: its own platform plays
                  // the whole release, every song, in that player.
                  if (playlist.kind === 'imported' && playable.length === 0 && releaseTarget) {
                    showRelease(playlist.id);
                    return;
                  }
                  void playRelease(playlist.tracks, playlist.name);
                }}
                label={`Play ${playlist.name}`}
              />
            )}
            {linkedOnly ? null : (
              <button
                type="button"
                onClick={() => {
                  if (!shuffle) toggleShuffle();
                  playTracks(playlist.tracks, 0, playlist.name);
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
              onClick={() => void share()}
              className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:text-chalk"
            >
              <Share2 className="h-4 w-4" /> Share
            </button>
            {sharedOnly ? (
              <button
                type="button"
                onClick={saveShared}
                className="inline-flex items-center gap-2 rounded-full bg-chalk px-4 py-2 text-sm font-semibold text-ink transition hover:scale-[1.02]"
              >
                <Plus className="h-4 w-4" /> Save to my library
              </button>
            ) : null}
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
              {fromYouTube
                ? `${playlist.tracks.length} songs imported from YouTube with their titles, artwork and real running times. The whole playlist plays in full, in order, in YouTube's official player — Anniefy never downloads or re-hosts the audio, and the ads there pay the rights holders.`
                : playlist.id.startsWith('deezer:')
                ? `${playlist.tracks.length} songs from Deezer's catalogue. Pressing play first looks for each song as a full independent upload; the rest play in Deezer's own player — 30 seconds signed out, the whole song once you sign in there. Anniefy never streams or re-hosts their audio itself.`
                : `Imported metadata from Spotify. ${playable.length} of ${playlist.tracks.length} tracks stream in full from independent uploads, and pressing play looks for a full upload for the rest before handing them to Spotify's player, which plays 30 seconds to signed-out listeners. Anniefy never re-hosts or streams Spotify's audio itself.`}
            </p>
          ) : null}
          {playlist.kind === 'audius' ? (
            <p className="mt-4 max-w-2xl text-[11px] leading-relaxed text-fog/80">
              Curated on Anniefy from artist uploads on Audius. Rights stay with each artist.
            </p>
          ) : null}
        </div>
      </header>

      {playlist.kind === 'imported' ? <PlaylistEmbed playlist={playlist} /> : null}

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
