import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ExternalLink, Import, KeyRound, Link2, Loader2, MonitorPlay, ShieldCheck } from 'lucide-react';
import {
  beginSpotifyLogin,
  getSpotifyToken,
  importPlaylist,
  parsePlaylistId,
  spotifyClientId,
  storeSpotifyToken,
  type ImportResult,
} from '../lib/spotify';
import { importSpotifyLink, LinkTracksUnavailable, resolveSpotifyLink } from '../lib/spotifyLink';
import { importYoutubePlaylist, youtubeEnabled, type YoutubeImport } from '../lib/youtube';
import { toPathId } from '../lib/ids';
import { useApp } from '../store/app';
import type { Playlist } from '../types';
import { Badge } from '../components/ui';

const DEFAULT_PLAYLIST = 'https://open.spotify.com/playlist/3HI23UgK9Vnp085nnHh8jt?si=4abe2f7dd3bd4c21';

export function ImportPage() {
  const saveImported = useApp((state) => state.saveImportedPlaylist);
  const [playlistUrl, setPlaylistUrl] = useState(DEFAULT_PLAYLIST);
  const [linked, setLinked] = useState<Playlist | null>(null);
  const [matched, setMatched] = useState<ImportResult | null>(null);
  const [token, setToken] = useState(getSpotifyToken()?.accessToken ?? '');
  const [busy, setBusy] = useState<'link' | 'match' | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkNote, setLinkNote] = useState<string | null>(null);

  // YouTube is the one source that plays mainstream releases in full, so its
  // import is its own panel rather than an advanced option.
  const [ytUrl, setYtUrl] = useState('');
  const [ytBusy, setYtBusy] = useState(false);
  const [ytProgress, setYtProgress] = useState<{ done: number; total: number } | null>(null);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytAdded, setYtAdded] = useState<YoutubeImport | null>(null);

  const clientId = spotifyClientId();
  const youtubeReady = youtubeEnabled();

  const importFromYoutube = async () => {
    setYtError(null);
    setYtAdded(null);
    setYtProgress({ done: 0, total: 0 });
    setYtBusy(true);
    try {
      const imported = await importYoutubePlaylist(ytUrl, {
        onProgress: (done, total) => setYtProgress({ done, total }),
      });
      saveImported(imported.playlist);
      setYtAdded(imported);
    } catch (problem) {
      setYtError(problem instanceof Error ? problem.message : 'That playlist could not be imported.');
    } finally {
      setYtBusy(false);
      setYtProgress(null);
    }
  };

  const reset = () => {
    setLinked(null);
    setMatched(null);
    setProgress(null);
    setError(null);
    setLinkNote(null);
  };

  /**
   * No token and no sign-in: the public playlist view carries every song, and
   * the deployment's function reads it. Each song is then matched to its own
   * upload, so the playlist really plays. A host with no function can still add
   * the link's public name and cover, and says why it stopped there.
   */
  const addByLink = async () => {
    if (!parsePlaylistId(playlistUrl)) {
      setError('Paste a full Spotify playlist link, or just its 22-character id.');
      return;
    }
    setBusy('link');
    setError(null);
    setLinkNote(null);
    setMatched(null);
    setLinked(null);
    setProgress({ done: 0, total: 0 });
    try {
      const imported = await importSpotifyLink(playlistUrl, {
        onProgress: (done, total) => setProgress({ done, total }),
      });
      saveImported(imported.playlist);
      setMatched(imported);
    } catch (problem) {
      if (problem instanceof LinkTracksUnavailable) {
        try {
          const playlist = await resolveSpotifyLink(playlistUrl);
          saveImported(playlist);
          setLinked(playlist);
          setLinkNote(
            'This copy of Anniefy has no playlist reader deployed, so the link was added with its name and cover only. The site on Vercel reads and matches every song.',
          );
        } catch (fallback) {
          setError(fallback instanceof Error ? fallback.message : 'That link could not be added. Try another.');
        }
      } else {
        setError(problem instanceof Error ? problem.message : 'That playlist could not be imported. Try again.');
      }
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const connect = async () => {
    setError(null);
    try {
      await beginSpotifyLogin();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not start Spotify sign-in.');
    }
  };

  /** Optional upgrade: read the track list and match each song to a full upload. */
  const matchTracks = async () => {
    const playlistId = parsePlaylistId(playlistUrl);
    if (!playlistId) {
      setError('Paste a full Spotify playlist link, or just its 22-character id.');
      return;
    }
    if (!token.trim()) {
      setError('Paste an access token, or use Connect with Spotify above.');
      return;
    }
    setBusy('match');
    setError(null);
    setLinked(null);
    setProgress({ done: 0, total: 0 });
    try {
      const imported = await importPlaylist({
        playlistId,
        token: token.trim(),
        onProgress: (done, total) => setProgress({ done, total }),
      });
      storeSpotifyToken(token.trim(), 3000);
      saveImported(imported.playlist);
      setMatched(imported);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The import failed. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const added = linked ?? matched?.playlist ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <Badge tone="violet">
          <Import className="h-3 w-3" /> Spotify import
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">Bring your playlist over</h1>
        <p className="mt-2 text-sm leading-relaxed text-fog">
          Paste any public Spotify playlist link. Anniefy reads its real songs — title, artist, cover and order — and
          matches each one to its own YouTube upload, so the whole playlist plays here in full. No account and no access
          token, and nothing opens in another app or tab.
        </p>
      </header>

      {added ? (
        <div className="rounded-2xl border border-mint/30 bg-mint/5 p-5">
          <p className="flex items-center gap-2 font-medium text-mint">
            <CheckCircle2 className="h-5 w-5" /> Added to your library
          </p>
          <p className="mt-2 text-sm leading-relaxed text-fog">
            {matched
              ? `“${matched.playlist.name}” is in your library with ${matched.total} songs. ${matched.matched} of them are matched to their own YouTube upload and play in full in YouTube’s official player. ${matched.total - matched.matched} have no safe match, so they stay marked unmatched, and every row’s menu can change a match.`
              : `“${added.name}” is ready. Open it and press play: Anniefy matches its songs to open uploads of the same recording and plays them here, in order — no Spotify player and no 30-second cut-off.`}
          </p>
          {matched?.truncated ? (
            <p className="mt-2 text-xs leading-relaxed text-pink">
              Spotify’s public view lists the first 100 songs. Add these, then read the rest with a token in the advanced
              option below — the songs already imported stay.
            </p>
          ) : null}
          {matched && matched.reported > matched.total ? (
            <p className="mt-2 text-xs leading-relaxed text-pink">
              Spotify lists {matched.reported} songs but only {matched.total} could be read. Import again to fetch the
              rest — nothing already added is lost.
            </p>
          ) : null}
          {linkNote ? <p className="mt-2 text-xs leading-relaxed text-pink">{linkNote}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              to={`/playlist/${toPathId(added.id)}`}
              className="rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink"
            >
              Open the playlist
            </Link>
            <Link
              to="/dj"
              className="rounded-full border border-line px-4 py-2 text-sm text-chalk transition hover:border-violet/40"
            >
              Let the DJ run it
            </Link>
            <button type="button" onClick={reset} className="rounded-full border border-line px-4 py-2 text-sm">
              Add another
            </button>
          </div>
          {linked && !matched ? (
            <p className="mt-3 text-[11px] leading-relaxed text-fog/80">
              To read its songs and play them, open the advanced option below and import again — it replaces this copy
              with the real tracks where a safe match exists.
            </p>
          ) : null}
        </div>
      ) : null}

      <section className="space-y-4 rounded-2xl border border-line bg-surface/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-2 text-sm font-medium">
              <MonitorPlay className="h-4 w-4 text-pink" /> YouTube playlist
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-fog">
              Every song in full, in order, in YouTube’s official player. A 500-song playlist is read page by page, so
              none are left behind.
            </p>
          </div>
          <Badge tone="mint">Full songs</Badge>
        </div>
        <input
          value={ytUrl}
          onChange={(event) => setYtUrl(event.target.value)}
          placeholder="https://www.youtube.com/playlist?list=…"
          className="h-11 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
        />
        {ytError ? (
          <p className="rounded-xl border border-pink/30 bg-pink/5 px-3 py-2 text-sm text-pink">{ytError}</p>
        ) : null}
        {ytProgress && ytProgress.total > 0 ? (
          <p className="text-[11px] text-fog">
            Reading {ytProgress.done} of {ytProgress.total} songs from YouTube…
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={importFromYoutube}
            disabled={ytBusy || !ytUrl.trim()}
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-60"
          >
            {ytBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MonitorPlay className="h-4 w-4" />}
            {ytBusy ? 'Reading the playlist…' : 'Import from YouTube'}
          </button>
          {!youtubeReady ? (
            <span className="text-[11px] text-fog/80">
              Needs <code className="text-mint">VITE_YOUTUBE_API_KEY</code> — see docs/SOURCES.md.
            </span>
          ) : null}
        </div>
        {ytAdded ? (
          <div className="rounded-xl border border-mint/30 bg-mint/5 p-3">
            <p className="flex items-center gap-2 text-sm font-medium text-mint">
              <CheckCircle2 className="h-4 w-4" /> “{ytAdded.playlist.name}” added — {ytAdded.total} songs
            </p>
            <Link
              to={`/playlist/${toPathId(ytAdded.playlist.id)}`}
              className="mt-2 inline-flex text-sm text-chalk underline decoration-mint/50 hover:text-mint"
            >
              Open the playlist
            </Link>
          </div>
        ) : null}
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-surface/60 p-5">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium">
            <Link2 className="h-4 w-4 text-violet" /> Shared playlist link
          </p>
          <input
            value={playlistUrl}
            onChange={(event) => setPlaylistUrl(event.target.value)}
            placeholder="https://open.spotify.com/playlist/…"
            className="mt-2 h-11 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-fog">
            Any public playlist. Paste as many links as you like — nothing needs to be installed or signed in.
          </p>
        </div>

        {error ? <p className="rounded-xl border border-pink/30 bg-pink/5 px-3 py-2 text-sm text-pink">{error}</p> : null}

        {busy === 'link' && progress && progress.total > 0 ? (
          <div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet to-mint transition-all"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-fog">
              Matching {progress.done} of {progress.total} songs to YouTube uploads…
            </p>
          </div>
        ) : null}

        <button
          type="button"
          onClick={addByLink}
          disabled={busy !== null}
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet via-pink to-mint px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-60"
        >
          {busy === 'link' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Import className="h-4 w-4" />}
          {busy === 'link' ? 'Reading the playlist…' : 'Import playlist'}
        </button>
      </section>

      <details className="rounded-2xl border border-line bg-surface/40 p-5">
        <summary className="cursor-pointer text-sm font-medium">
          Advanced — private playlists and more than 100 songs
        </summary>
        <p className="mt-2 text-[11px] leading-relaxed text-fog">
          A public link is read from Spotify’s own public playlist view, which stops at its first 100 songs. A token
          reads every page through Spotify’s Web API instead — so it works for private playlists too — and Anniefy
          matches each song to its own upload: same title, same artist and a running time that agrees.
        </p>

        <div className="mt-3 rounded-xl border border-line bg-ink/60 p-3">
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
            Needs <code className="text-mint">playlist-read-private</code>. Tokens last about an hour and stay in this
            tab's session storage only.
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
          <div className="mt-3">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet to-mint transition-all"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-fog">
              Matching {progress.done} of {progress.total} songs to YouTube uploads…
            </p>
          </div>
        ) : null}

        <button
          type="button"
          onClick={matchTracks}
          disabled={busy !== null}
          className="mt-4 inline-flex items-center gap-2 rounded-full border border-line px-5 py-2.5 text-sm font-medium disabled:opacity-60"
        >
          {busy === 'match' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Import className="h-4 w-4" />}
          {busy === 'match' ? 'Matching…' : 'Import with matching'}
        </button>
      </details>

      <section className="rounded-2xl border border-line bg-surface/40 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4 text-mint" /> What this does and does not do
        </h2>
        <ul className="mt-3 space-y-2 text-xs leading-relaxed text-fog">
          <li>· A public link needs no sign-in: Anniefy reads its real songs from Spotify’s public playlist view.</li>
          <li>· Each imported song plays in full in YouTube's official player inside Anniefy once it is matched.</li>
          <li>· A match needs the same title, artist and running time — never a remix, cover or live take.</li>
          <li>· An unmatched song is marked as unmatched, and its track menu can pick another upload.</li>
          <li>· YouTube playlists arrive complete and play in full in YouTube’s official player.</li>
          <li>· Anniefy never downloads, proxies or re-hosts Spotify or YouTube audio.</li>
        </ul>
        <p className="mt-3 text-[11px] text-fog/70">
          Full setup notes live in <code className="text-mint">docs/SPOTIFY.md</code>.
        </p>
      </section>
    </div>
  );
}
