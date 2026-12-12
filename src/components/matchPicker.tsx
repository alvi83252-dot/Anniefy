import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Search, X } from 'lucide-react';
import type { Track, YoutubeMatch } from '../types';
import { candidateMatch, searchCandidates } from '../lib/youtubeMatch';
import { matchScore } from '../lib/match';
import { fmtTime } from '../lib/format';
import { useApp } from '../store/app';
import { Badge, Cover, Modal } from './ui';

/**
 * Lets the listener replace the upload a song was matched to. Anniefy's own
 * auto-match never guesses, so when the wrong version is picked this is the
 * honest fix: search YouTube, look at the actual titles, and choose one.
 */
export function YouTubeMatchPicker({
  track,
  open,
  onClose,
}: {
  track: Track;
  open: boolean;
  onClose: () => void;
}) {
  const saveMatch = useApp((state) => state.setTrackYoutube);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YoutubeMatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery(`${track.title} ${track.artist.split(',')[0] ?? ''}`.trim());
    setResults([]);
    setError(null);
    setSearched(false);
  }, [open, track.id, track.title, track.artist]);

  const find = async () => {
    setBusy(true);
    setError(null);
    try {
      const { candidates, problem } = await searchCandidates(query, 10);
      // The closest title, artist and running time come first, so the right
      // upload is usually the first row instead of somewhere down a list of
      // reactions and covers.
      const matches = candidates
        .map((candidate) => ({
          candidate,
          match: candidateMatch(candidate),
          score: matchScore(
            { title: track.title, artist: track.artist },
            { title: candidate.title, artist: candidate.artist },
          ),
        }))
        .filter(
          (entry): entry is { candidate: (typeof candidates)[number]; match: YoutubeMatch; score: number } =>
            Boolean(entry.match),
        )
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.match);
      setResults(matches);
      setSearched(true);
      if (matches.length === 0) {
        setError(problem ?? 'YouTube returned no videos for that search.');
      }
    } catch (problem) {
      setSearched(true);
      setError(problem instanceof Error ? problem.message : 'YouTube could not be searched.');
    } finally {
      setBusy(false);
    }
  };

  const choose = (match: YoutubeMatch | null) => {
    saveMatch(track.id, {
      youtube: match,
      matchNote: match ? null : 'No YouTube match set — this song cannot play yet.',
    });
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={`YouTube match — ${track.title}`}>
      <p className="text-[11px] leading-relaxed text-fog">
        This song plays in YouTube’s official player. If the match is wrong, search again and choose the upload you want.
        Anniefy never plays a different recording without saying so.
      </p>

      <div className="mt-3 rounded-xl border border-line bg-ink/60 px-3 py-2">
        <p className="text-[11px] uppercase tracking-wide text-fog">Current match</p>
        {track.youtube ? (
          <div className="mt-1.5 flex items-center gap-2">
            <Cover src={track.youtube.art} alt={track.youtube.title} className="h-9 w-9" rounded="rounded-md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{track.youtube.title}</p>
              <p className="truncate text-[11px] text-fog">
                {track.youtube.artist}
                {track.youtube.durationMs ? ` · ${fmtTime(track.youtube.durationMs)}` : ''}
              </p>
            </div>
            {track.youtube.variant ? <Badge tone="violet">{track.youtube.variant}</Badge> : null}
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-pink">{track.matchNote ?? 'No YouTube upload matched this song.'}</p>
        )}
        {track.youtube ? (
          <button
            type="button"
            onClick={() => choose(null)}
            className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-fog transition hover:text-pink"
          >
            <X className="h-3 w-3" /> Remove this match
          </button>
        ) : null}
      </div>

      <div className="mt-4 flex gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void find();
          }}
          placeholder="Song title and artist"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
        />
        <button
          type="button"
          onClick={() => void find()}
          disabled={busy || !query.trim()}
          className="inline-flex items-center gap-1.5 rounded-full bg-chalk px-4 text-sm font-semibold text-ink disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          {busy ? 'Searching' : 'Search'}
        </button>
      </div>

      {error ? (
        <p className="mt-2 rounded-xl border border-pink/30 bg-pink/5 px-3 py-2 text-[11px] leading-relaxed text-pink">
          {error}
        </p>
      ) : null}

      {results.length > 0 ? (
        <div className="mt-3 max-h-64 space-y-1 overflow-y-auto pr-1">
          {results.map((match) => (
            <button
              key={match.videoId}
              type="button"
              onClick={() => choose(match)}
              className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left transition hover:bg-raised"
            >
              <Cover src={match.art} alt={match.title} className="h-10 w-10" rounded="rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{match.title}</span>
                <span className="block truncate text-[11px] text-fog">
                  {match.artist}
                  {match.durationMs ? ` · ${fmtTime(match.durationMs)}` : ''}
                </span>
              </span>
              {match.variant ? <Badge tone="violet">{match.variant}</Badge> : <CheckCircle2 className="h-4 w-4 text-mint" />}
            </button>
          ))}
        </div>
      ) : null}

      {searched && results.length === 0 && !error ? (
        <p className="mt-2 text-[11px] text-fog">No videos came back. Try fewer words.</p>
      ) : null}
    </Modal>
  );
}
