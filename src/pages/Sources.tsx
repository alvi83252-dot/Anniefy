import { Link } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, CircleAlert, Database, Info, ShieldCheck } from 'lucide-react';
import { FULL_LENGTH_LABEL, STATUS_LABEL, providerCards } from '../lib/providers/registry';
import { Badge } from '../components/ui';
import { cn } from '../lib/cn';

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-fog">{label}</dt>
      <dd className="mt-1 leading-relaxed text-chalk/90">{value}</dd>
    </div>
  );
}

export function SourcesPage() {
  const cards = providerCards();
  const live = cards.filter((entry) => entry.current === 'live');
  const other = cards.filter((entry) => entry.current !== 'live');
  const verified = cards.filter((entry) => entry.fullLength === 'verified').length;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Music sources</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">
          Anniefy searches every source below at once. Each entry states the catalogue, what it takes to
          access, what playback is permitted and what it costs. Full-length is only claimed where a whole
          track has actually been streamed and probed — a preview is always labelled as a preview.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge tone="mint">
            <CheckCircle2 className="h-3 w-3" /> {live.length} sources streaming now
          </Badge>
          <Badge tone="violet">
            <ShieldCheck className="h-3 w-3" /> {verified} full-length verified
          </Badge>
          <Badge>
            <Database className="h-3 w-3" /> {cards.length} investigated
          </Badge>
        </div>
      </header>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-fog">Streaming now</h2>
        <div className="space-y-4">
          {live.map((entry) => (
            <article key={entry.id} className="rounded-2xl border border-line bg-surface/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-semibold">{entry.name}</h3>
                  <p className="mt-1 text-sm text-fog">{entry.summary}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="mint">{STATUS_LABEL[entry.current]}</Badge>
                  <Badge tone={entry.fullLength === 'verified' ? 'violet' : 'muted'}>
                    {FULL_LENGTH_LABEL[entry.fullLength]}
                  </Badge>
                </div>
              </div>

              <dl className="mt-4 grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2">
                <Detail label="Catalogue" value={entry.catalogue} />
                <Detail label="Access" value={entry.access} />
                <Detail label="Playback permission" value={entry.playback} />
                <Detail label="Cost" value={entry.cost} />
                <Detail label="Licence" value={entry.licence} />
              </dl>

              <ul className="mt-4 space-y-1.5 text-xs leading-relaxed text-fog">
                {entry.notes.map((note) => (
                  <li key={note} className="flex gap-2">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet" />
                    {note}
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex flex-wrap gap-3 text-xs">
                <a
                  href={entry.homepage}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-mint hover:underline"
                >
                  Source site <ArrowUpRight className="h-3 w-3" />
                </a>
                {entry.docsUrl ? (
                  <a
                    href={entry.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-fog hover:text-chalk"
                  >
                    API documentation <ArrowUpRight className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-sm font-semibold uppercase tracking-wider text-fog">
          Investigated, not streaming here
        </h2>
        <p className="mb-3 text-xs text-fog">
          These are real catalogues, but each is blocked by a technical or licensing limit. Listing them
          keeps the picture honest: nothing is silently pretending to be available.
        </p>
        <div className="space-y-3">
          {other.map((entry) => (
            <article key={entry.id} className="rounded-2xl border border-line/70 bg-surface/35 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 font-display text-base font-semibold">
                    {entry.name}
                    <span className="text-[11px] font-normal text-fog">{entry.catalogue}</span>
                  </h3>
                  <p className="mt-1 text-xs text-fog">{entry.summary}</p>
                </div>
                <Badge tone="muted">{STATUS_LABEL[entry.current]}</Badge>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-fog">{entry.playback}</p>
              <p className="mt-1 text-xs leading-relaxed text-fog/80">{entry.access}</p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                <span className="text-fog/80">Cost: {entry.cost}</span>
                <a
                  href={entry.homepage}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-fog hover:text-chalk"
                >
                  Visit <ArrowUpRight className="h-3 w-3" />
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface/60 p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <ShieldCheck className="h-4 w-4 text-mint" /> How playback is labelled
        </h2>
        <div className="mt-3 grid gap-3 text-xs leading-relaxed text-fog sm:grid-cols-3">
          <div className="rounded-xl border border-line/70 p-3">
            <p className="mb-1 flex items-center gap-1.5 font-medium text-mint">
              <CheckCircle2 className="h-3.5 w-3.5" /> Full
            </p>
            Anniefy streams the complete authorised file, and seeking works across the whole track.
          </div>
          <div className="rounded-xl border border-line/70 p-3">
            <p className="mb-1 flex items-center gap-1.5 font-medium text-violet">
              <CircleAlert className="h-3.5 w-3.5" /> Preview
            </p>
            Only an excerpt is authorised. It is badged as a preview everywhere and never presented as the song.
          </div>
          <div className="rounded-xl border border-line/70 p-3">
            <p className="mb-1 flex items-center gap-1.5 font-medium text-chalk">
              <ArrowUpRight className="h-3.5 w-3.5" /> External
            </p>
            The platform that owns the licence plays the full song in its own player.
          </div>
        </div>
        <p className={cn('mt-4 text-xs leading-relaxed text-fog')}>
          Adding a source means one provider object with a <code className="text-mint">search()</code> and a{' '}
          <code className="text-mint">status()</code>. Search, dedupe, caching, rate limits and the player
          are shared, so a new catalogue does not touch the rest of the app. See{' '}
          <code className="text-mint">docs/SOURCES.md</code>.
        </p>
        <Link to="/search" className="mt-4 inline-flex text-sm text-violet hover:underline">
          Search every source
        </Link>
      </section>
    </div>
  );
}
