import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Inbox, Library, Music, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { GENRES } from '../lib/catalog';
import { relTime } from '../lib/format';
import { useApp } from '../store/app';
import { usePlayTracks } from '../lib/usePlay';
import { Badge, Cover, Empty } from '../components/ui';
import type { Submission } from '../types';

type Tab = 'review' | 'add' | 'manage' | 'licensing';

export function AdminPage() {
  const user = useApp((state) => state.user);
  const submissions = useApp((state) => state.db.submissions);
  const catalog = useApp((state) => state.db.catalog);
  const review = useApp((state) => state.reviewSubmission);
  const addTrack = useApp((state) => state.addCatalogTrack);
  const removeTrack = useApp((state) => state.removeCatalogTrack);
  const editTrack = useApp((state) => state.editCatalogTrack);
  const playTracks = usePlayTracks();
  const [tab, setTab] = useState<Tab>('review');

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [artUrl, setArtUrl] = useState('');
  const [genre, setGenre] = useState(GENRES[0].value);
  const [license, setLicense] = useState('');

  const pending = submissions.filter((submission) => submission.status === 'pending');

  if (!user || user.role !== 'admin') {
    return (
      <Empty
        title="Administrators only"
        message="This area publishes music and reviews submissions. The first account created on a device becomes its administrator."
        action={
          <Link to={user ? '/' : '/signup'} className="rounded-full border border-line px-4 py-2 text-sm">
            {user ? 'Back to Home' : 'Create the admin account'}
          </Link>
        }
      />
    );
  }

  const publish = (event: FormEvent) => {
    event.preventDefault();
    const isHttp = (value: string) => /^https?:\/\//i.test(value.trim());
    if (title.trim().length < 1 || artist.trim().length < 1) return;
    if (!isHttp(audioUrl)) {
      useApp.getState().notify('Paste a direct https link to the audio file.');
      return;
    }
    if (!license.trim()) {
      useApp.getState().notify('Add the licence or written permission for this track.');
      return;
    }
    addTrack({
      id: `local:${Date.now().toString(36)}`,
      source: 'local',
      sourceId: Date.now().toString(36),
      title: title.trim(),
      artist: artist.trim(),
      artistId: null,
      album: null,
      albumId: null,
      art: isHttp(artUrl) ? artUrl.trim() : null,
      durationMs: 0,
      genre,
      mood: null,
      year: new Date().getFullYear().toString(),
      license: license.trim(),
      attribution: artist.trim(),
      permalink: null,
      externalUrl: null,
      audioUrl: audioUrl.trim(),
      playable: true,
    });
    setTitle('');
    setArtist('');
    setAudioUrl('');
    setArtUrl('');
    setLicense('');
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Badge tone="violet">
            <ShieldCheck className="h-3 w-3" /> Administration
          </Badge>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">Catalogue control</h1>
          <p className="mt-2 text-sm text-fog">
            Review artist submissions, publish approved tracks and keep licensing records together.
          </p>
        </div>
        <div className="flex gap-3 text-center">
          <div className="rounded-xl border border-line bg-surface px-4 py-2">
            <p className="font-display text-xl font-semibold">{pending.length}</p>
            <p className="text-[11px] text-fog">pending</p>
          </div>
          <div className="rounded-xl border border-line bg-surface px-4 py-2">
            <p className="font-display text-xl font-semibold">{catalog.length}</p>
            <p className="text-[11px] text-fog">published</p>
          </div>
        </div>
      </header>

      <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
        {(
          [
            { value: 'review', label: 'Review' },
            { value: 'add', label: 'Publish a track' },
            { value: 'manage', label: 'Catalogue' },
            { value: 'licensing', label: 'Licensing' },
          ] as { value: Tab; label: string }[]
        ).map((entry) => (
          <button
            key={entry.value}
            type="button"
            onClick={() => setTab(entry.value)}
            className={
              entry.value === tab
                ? 'shrink-0 rounded-full bg-chalk px-4 py-1.5 text-xs font-semibold text-ink'
                : 'shrink-0 rounded-full border border-line px-4 py-1.5 text-xs text-fog'
            }
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab === 'review' ? (
        pending.length === 0 ? (
          <Empty title="Nothing waiting" message="Artist submissions appear here for approval before anything goes live." />
        ) : (
          <div className="space-y-3">
            {pending.map((submission) => (
              <SubmissionRow key={submission.id} submission={submission} onReview={review} />
            ))}
          </div>
        )
      ) : null}

      {tab === 'add' ? (
        <form onSubmit={publish} className="rounded-2xl border border-line bg-surface/60 p-5">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Plus className="h-4 w-4 text-mint" /> Publish an approved track
          </p>
          <p className="mt-1 text-xs text-fog">
            Only add audio you are licensed to distribute. The player streams the file you link; Anniefy does not
            re-host it.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Title" value={title} onChange={setTitle} placeholder="Song title" />
            <Field label="Artist" value={artist} onChange={setArtist} placeholder="Artist name" />
            <Field label="Audio URL (mp3, ogg, m4a)" value={audioUrl} onChange={setAudioUrl} placeholder="https://…" />
            <Field label="Artwork URL" value={artUrl} onChange={setArtUrl} placeholder="https://…" />
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">Genre</span>
              <select
                value={genre}
                onChange={(event) => setGenre(event.target.value)}
                className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
              >
                {GENRES.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label="Licence / permission"
              value={license}
              onChange={setLicense}
              placeholder="CC BY 4.0, written permission, …"
            />
          </div>
          <button
            type="submit"
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink"
          >
            <Plus className="h-4 w-4" /> Publish track
          </button>
        </form>
      ) : null}

      {tab === 'manage' ? (
        catalog.length === 0 ? (
          <Empty
            title="No published tracks yet"
            message="Approve a submission or publish a licensed track and it appears here, in the player and in the catalogue."
          />
        ) : (
          <div className="space-y-2">
            {catalog.map((track) => (
              <div key={track.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface/50 p-2.5">
                <Cover src={track.art} alt={track.title} className="h-12 w-12" rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{track.title}</p>
                  <p className="truncate text-xs text-fog">
                    {track.artist} · {track.license}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => playTracks([track], 0, 'Admin preview')}
                  className="grid h-9 w-9 place-items-center rounded-full text-fog hover:text-mint"
                  aria-label={`Preview ${track.title}`}
                >
                  <Music className="h-4 w-4" />
                </button>
                <select
                  value={track.genre ?? GENRES[0].value}
                  onChange={(event) => editTrack(track.id, { genre: event.target.value })}
                  className="hidden h-9 rounded-lg border border-line bg-ink px-2 text-xs sm:block"
                  aria-label="Genre"
                >
                  {GENRES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Remove “${track.title}” from the catalogue?`)) removeTrack(track.id);
                  }}
                  className="grid h-9 w-9 place-items-center rounded-full text-fog hover:text-pink"
                  aria-label={`Remove ${track.title}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : null}

      {tab === 'licensing' ? (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[320px] text-left text-sm">
            <thead className="bg-surface text-[11px] uppercase tracking-wider text-fog">
              <tr>
                <th className="px-4 py-3">Track</th>
                <th className="px-4 py-3">Artist</th>
                <th className="hidden px-4 py-3 sm:table-cell">Licence</th>
                <th className="hidden px-4 py-3 lg:table-cell">Source</th>
              </tr>
            </thead>
            <tbody>
              {catalog.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-fog">
                    No published tracks yet.
                  </td>
                </tr>
              ) : (
                catalog.map((track) => (
                  <tr key={track.id} className="border-t border-line/70">
                    <td className="px-4 py-3 font-medium">{track.title}</td>
                    <td className="px-4 py-3 text-fog">{track.artist}</td>
                    <td className="hidden px-4 py-3 text-fog sm:table-cell">{track.license ?? '—'}</td>
                    <td className="hidden px-4 py-3 text-fog lg:table-cell">
                      {track.audioUrl ? (
                        <a href={track.audioUrl} target="_blank" rel="noreferrer" className="text-violet hover:underline">
                          Audio file
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      <p className="flex items-center gap-2 text-[11px] text-fog/70">
        <Library className="h-3.5 w-3.5" /> Admin actions on this build are stored on this device. Cloud storage
        requires Supabase keys.
      </p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-fog">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
      />
    </label>
  );
}

function SubmissionRow({
  submission,
  onReview,
}: {
  submission: Submission;
  onReview: (id: string, status: 'approved' | 'rejected', note?: string) => void;
}) {
  const [note, setNote] = useState('');

  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Inbox className="h-4 w-4 text-violet" /> {submission.title}
          </p>
          <p className="mt-0.5 text-xs text-fog">
            {submission.artist} · {relTime(submission.submittedAt)} · {submission.contact || 'no contact'}
          </p>
        </div>
        <Badge>{submission.status}</Badge>
      </div>

      <div className="mt-3 grid gap-2 text-[11px] text-fog sm:grid-cols-2">
        <p className="truncate">
          Audio: <a href={submission.audioUrl} target="_blank" rel="noreferrer" className="text-violet hover:underline">{submission.audioUrl}</a>
        </p>
        <p className="truncate">Licence: {submission.license}</p>
        {submission.artUrl ? <p className="truncate">Art: {submission.artUrl}</p> : null}
        {submission.note ? <p className="sm:col-span-2">Note: {submission.note}</p> : null}
      </div>

      <input
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Review note (optional)"
        className="mt-3 h-9 w-full rounded-lg border border-line bg-ink px-3 text-xs outline-none focus:border-violet/50"
      />

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onReview(submission.id, 'approved', note)}
          className="inline-flex items-center gap-1.5 rounded-full bg-mint px-4 py-1.5 text-xs font-semibold text-ink"
        >
          <Check className="h-3.5 w-3.5" /> Approve
        </button>
        <button
          type="button"
          onClick={() => onReview(submission.id, 'rejected', note)}
          className="inline-flex items-center gap-1.5 rounded-full border border-line px-4 py-1.5 text-xs text-fog hover:border-pink/40 hover:text-pink"
        >
          <X className="h-3.5 w-3.5" /> Reject
        </button>
      </div>
    </div>
  );
}
