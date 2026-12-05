import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Send, ShieldCheck } from 'lucide-react';
import { useApp } from '../store/app';
import { Badge } from '../components/ui';

export function SubmitPage() {
  const submitSelection = useApp((state) => state.submitSelection);
  const submissions = useApp((state) => state.db.submissions);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [artUrl, setArtUrl] = useState('');
  const [license, setLicense] = useState('');
  const [contact, setContact] = useState('');
  const [note, setNote] = useState('');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitSelection({ title, artist, audioUrl, artUrl, license, contact, note });
    setTitle('');
    setArtist('');
    setAudioUrl('');
    setArtUrl('');
    setLicense('');
    setNote('');
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <Badge tone="mint">
          <BadgeCheck className="h-3 w-3" /> For artists
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">Submit your music</h1>
        <p className="mt-2 text-sm leading-relaxed text-fog">
          Send a direct link to a track you own or are licensed to share. Every submission is reviewed before it
          becomes public, so nothing unverified goes live.
        </p>
      </header>

      <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border border-line bg-surface/60 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Track title" value={title} onChange={setTitle} placeholder="Song title" required />
          <Field label="Artist name" value={artist} onChange={setArtist} placeholder="Your artist name" required />
          <Field label="Audio file URL" value={audioUrl} onChange={setAudioUrl} placeholder="https://…/track.mp3" required />
          <Field label="Artwork URL" value={artUrl} onChange={setArtUrl} placeholder="https://…/art.jpg" />
          <Field label="Contact email" value={contact} onChange={setContact} placeholder="you@example.com" />
          <Field
            label="Licence or permission"
            value={license}
            onChange={setLicense}
            placeholder="You own it, CC BY, …"
            required
          />
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-fog">Anything we should know?</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            className="w-full rounded-xl border border-line bg-ink px-3 py-2 text-sm outline-none focus:border-violet/50"
          />
        </label>
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink"
        >
          <Send className="h-4 w-4" /> Send for review
        </button>
      </form>

      <section className="rounded-2xl border border-line bg-surface/40 p-5">
        <p className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="h-4 w-4 text-mint" /> How review works
        </p>
        <ol className="mt-3 space-y-2 text-xs leading-relaxed text-fog">
          <li>1. You send a link, a title and the licence you hold.</li>
          <li>2. An administrator checks the rights, the file and the metadata.</li>
          <li>3. Approved tracks are published to the catalogue with your attribution kept intact.</li>
          <li>4. You can ask for a removal at any time and it comes down.</li>
        </ol>
        <p className="mt-3 text-[11px] text-fog/70">
          {submissions.length} submissions are stored on this device, including reviewed ones.
        </p>
      </section>

      <p className="text-center text-xs text-fog/70">
        Looking for your library?{' '}
        <Link to="/library" className="text-violet hover:underline">
          Back to Anniefy
        </Link>
      </p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-fog">
        {label}
        {required ? <span className="text-pink"> *</span> : null}
      </span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
      />
    </label>
  );
}
