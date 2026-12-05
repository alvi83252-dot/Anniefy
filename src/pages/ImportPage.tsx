import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ExternalLink, Import, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import {
  beginSpotifyLogin,
  getSpotifyToken,
  importPlaylist,
  parsePlaylistId,
  spotifyClientId,
  storeSpotifyToken,
  type ImportResult,
} from '../lib/spotify';
import { toPathId } from '../lib/ids';
import { useApp } from '../store/app';
import { Badge } from '../components/ui';

const DEFAULT_PLAYLIST = 'https://open.spotify.com/playlist/3HI23UgK9Vnp085nnHh8jt?si=4abe2f7dd3bd4c21';

export function ImportPage() {
  const saveImported = useApp((state) => state.saveImportedPlaylist);
  const [playlistUrl, setPlaylistUrl] = useState(DEFAULT_PLAYLIST);
  const [token, setToken] = useState(getSpotifyToken()?.accessToken ?? '');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clientId = spotifyClientId();

  const connect = async () => {
    setError(null);
    try {
      await beginSpotifyLogin();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not start Spotify sign-in.');
    }
  };

  const run = async () => {
    const playlistId = parsePlaylistId(playlistUrl);
    if (!playlistId) {
      setError('Paste a full Spotify playlist link, or just its 22-character id.');
      return;
    }
    if (!token.trim()) {
      setError('Paste an access token, or connect Spotify in one tap above.');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress({ done: 0, total: 0 });
    try {
      const imported = await importPlaylist({
        playlistId,
        token: token.trim(),
        onProgress: (done, total) => setProgress({ done, total }),
      });
      storeSpotifyToken(token.trim(), 3000);
      saveImported(imported.playlist);
      setResult(imported);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The import failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <Badge tone="violet">
          <Import className="h-3 w-3" /> Spotify import
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">Bring your playlist over</h1>
        <p className="mt-2 text-sm leading-relaxed text-fog">
          Anniefy reads a playlist's titles, artists, artwork and links with your permission, then matches every track
          to an independent upload that can legally play here. Tracks without a match keep their Spotify link.
        </p>
      </header>

      {result ? (
        <div className="rounded-2xl border border-mint/30 bg-mint/5 p-5">
          <p className="flex items-center gap-2 font-medium text-mint">
            <CheckCircle2 className="h-5 w-5" /> Import complete
          </p>
          <p className="mt-2 text-sm text-fog">
            “{result.playlist.name}” is in your library with {result.total} tracks. {result.matched} of them have a
            playable independent upload; the rest open on Spotify.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              to={`/playlist/${toPathId(result.playlist.id)}`}
              className="rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink"
            >
              Open the playlist
            </Link>
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setProgress(null);
              }}
              className="rounded-full border border-line px-4 py-2 text-sm"
            >
              Import another
            </button>
          </div>
        </div>
      ) : (
        <section className="space-y-4 rounded-2xl border border-line bg-surface/60 p-5">
          <div>
            <p className="text-sm font-medium">Playlist link</p>
            <input
              value={playlistUrl}
              onChange={(event) => setPlaylistUrl(event.target.value)}
              placeholder="https://open.spotify.com/playlist/…"
              className="mt-2 h-11 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
            />
            <p className="mt-1.5 text-[11px] text-fog">
              Paste any playlist you own or that is shared publicly. No limit on how many you import.
            </p>
          </div>

          <div className="rounded-xl border border-line bg-ink/60 p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="h-4 w-4 text-violet" /> Access token
            </p>
            <textarea
              value={token}
              onChange={(event) => setToken(event.target.value)}
              rows={3}
              placeholder="BQ…"
              className="mt-2 w-full resize-none rounded-lg border border-line bg-ink px-3 py-2 font-mono text-[11px] leading-relaxed outline-none focus:border-violet/50"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-fog">
              Paste a Spotify access token with <code className="text-mint">playlist-read-private</code>. Tokens last
              about an hour and never leave this browser — they are kept in session storage only.
            </p>
            {clientId ? (
              <button
                type="button"
                onClick={connect}
                className="mt-3 inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm hover:border-violet/40"
              >
                <ExternalLink className="h-4 w-4" /> Connect with Spotify instead
              </button>
            ) : (
              <p className="mt-2 text-[11px] text-fog/80">
                One-tap sign-in activates when <code className="text-mint">VITE_SPOTIFY_CLIENT_ID</code> is set — see
                docs/SPOTIFY.md.
              </p>
            )}
          </div>

          {progress && progress.total > 0 ? (
            <div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet to-mint transition-all"
                  style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-fog">
                Matching {progress.done} of {progress.total} tracks to playable uploads…
              </p>
            </div>
          ) : null}

          {error ? (
            <p className="rounded-xl border border-pink/30 bg-pink/5 px-3 py-2 text-sm text-pink">{error}</p>
          ) : null}

          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Import className="h-4 w-4" />}
            {busy ? 'Importing…' : 'Import playlist'}
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-surface/40 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4 text-mint" /> What this does and does not do
        </h2>
        <ul className="mt-3 space-y-2 text-xs leading-relaxed text-fog">
          <li>· Reads playlist metadata through Spotify's official Web API, with your authorisation.</li>
          <li>· Matches each song to an artist-uploaded track on Audius so it can actually play here.</li>
          <li>· Never downloads, proxies or re-hosts Spotify audio, and never bypasses Spotify's restrictions.</li>
          <li>· Keeps the Spotify link on every track so you can open the original in one tap.</li>
        </ul>
        <p className="mt-3 text-[11px] text-fog/70">
          Full setup notes live in <code className="text-mint">docs/SPOTIFY.md</code>.
        </p>
      </section>
    </div>
  );
}
