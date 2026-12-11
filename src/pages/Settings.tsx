import { useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpCircle, CheckCircle2, Download, LogOut, ShieldCheck, Smartphone, Trash2, Upload } from 'lucide-react';
import { useApp } from '../store/app';
import { usePlayer } from '../store/player';
import { usePwa } from '../store/pwa';
import { beginSpotifyLogin, spotifyClientId, getSpotifyToken, clearSpotifyToken } from '../lib/spotify';
import {
  connectSpotifyPlayer,
  disconnectSpotifyPlayer,
  setSpotifyPlayerEnabled,
  spotifyPlayerSnapshot,
  subscribeSpotifyPlayer,
  type SpotifyPlayerStatus,
} from '../lib/spotifyPlayer';
import { hasVoiceKey, setVoiceKey } from '../lib/speech';
import { VoiceStudio } from '../components/voiceStudio';
import { fmtBytes, fmtCount } from '../lib/format';
import { useOffline } from '../store/offline';
import { cn } from '../lib/cn';
import { BACKGROUNDS, applyBackground, savedBackground, type BackgroundId } from '../lib/theme';
import { Badge } from '../components/ui';
import { cloudEnabled, type SyncStatus } from '../lib/cloud';
import { useUpdate } from '../store/update';

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-surface/60 p-5">
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {description ? <p className="mt-1 text-sm text-fog">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const SPOTIFY_PLAYER_LABEL: Record<SpotifyPlayerStatus, string> = {
  off: 'Off — songs go to their own platform',
  idle: 'Not connected yet',
  loading: 'Starting…',
  ready: 'Connected · Spotify Premium',
  error: 'Not playing',
};

function syncLabel(sync: SyncStatus): string {
  if (sync.state === 'off') return 'This build saves accounts on this device only.';
  if (sync.state === 'saving') return 'Saving to your account…';
  if (sync.state === 'saved') {
    return `Saved to your account at ${new Date(sync.at).toLocaleTimeString()} — likes, playlists and history are already backed up.`;
  }
  if (sync.state === 'error') return sync.detail || 'The last save did not reach your account.';
  return 'Ready — every like, playlist and play is written to your account as it happens.';
}

export function SettingsPage() {
  const user = useApp((state) => state.user);
  const lib = useApp((state) => state.lib);
  const busy = useApp((state) => state.busy);
  const sync = useApp((state) => state.sync);
  const updateProfile = useApp((state) => state.updateProfile);
  const changePassword = useApp((state) => state.changePassword);
  const deleteAccount = useApp((state) => state.deleteAccount);
  const logout = useApp((state) => state.logout);
  const notify = useApp((state) => state.notify);
  const clearHistory = useApp((state) => state.clearHistory);
  const clearSearches = useApp((state) => state.clearSearches);
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [background, setBackground] = useState<BackgroundId>(() => savedBackground());
  const [voiceKeySaved, setVoiceKeySaved] = useState(() => hasVoiceKey());
  const [keyDraft, setKeyDraft] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const spotify = getSpotifyToken();
  const spotifyPlayer = useSyncExternalStore(subscribeSpotifyPlayer, spotifyPlayerSnapshot);
  const clientId = spotifyClientId();
  const savedSongs = useOffline((state) => state.entries);
  const removeDownload = useOffline((state) => state.remove);
  const clearDownloads = useOffline((state) => state.clear);
  const offline = Object.values(savedSongs);
  const canInstall = usePwa((state) => state.canInstall);
  const installed = usePwa((state) => state.installed);
  const install = usePwa((state) => state.install);
  const nativeBuild = useUpdate((state) => state.native);
  const buildNow = useUpdate((state) => state.current);
  const buildNext = useUpdate((state) => state.latest);
  const updateAvailable = useUpdate((state) => state.available);
  const updateChecking = useUpdate((state) => state.checking);
  const updateDetail = useUpdate((state) => state.detail);
  const checkForUpdates = useUpdate((state) => state.check);

  const onAvatar = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 350_000) {
      notify('Choose an image under 350 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      void updateProfile({ avatar: typeof reader.result === 'string' ? reader.result : null });
    };
    reader.readAsDataURL(file);
  };

  const exportLibrary = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      account: user ? { name: user.name, email: user.email } : null,
      liked: lib.liked,
      playlists: lib.playlists,
      following: lib.following,
      history: lib.history.slice(0, 250),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'anniefy-library.json';
    link.click();
    URL.revokeObjectURL(url);
    notify('Library exported');
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-2 text-sm text-fog">
          {user
            ? cloudEnabled
              ? 'Your profile and library are saved to your account and follow you to any device.'
              : 'Your profile and library live on this device. Nothing leaves your browser unless you export it.'
            : 'You are browsing as a guest. Create an account to add a profile and roll this library into it.'}
        </p>
      </header>

      {cloudEnabled && user ? (
        <Section title="Cloud sync" description="What your account is doing right now.">
          <p className="flex items-start gap-2 text-sm">
            <span
              className={cn(
                'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                sync.state === 'saved'
                  ? 'bg-mint'
                  : sync.state === 'saving'
                    ? 'bg-violet'
                    : sync.state === 'error'
                      ? 'bg-pink'
                      : 'bg-fog',
              )}
            />
            <span className={cn('leading-relaxed', sync.state === 'error' ? 'text-pink' : 'text-fog')}>
              {syncLabel(sync)}
            </span>
          </p>
        </Section>
      ) : null}

      <Section
        title="Install the app"
        description="Full-screen playback, home-screen icon and the same library — no store needed."
      >
        {installed ? (
          <p className="flex items-center gap-2 text-sm text-mint">
            <CheckCircle2 className="h-4 w-4" /> Anniefy is installed on this device.
          </p>
        ) : canInstall ? (
          <button
            type="button"
            onClick={() => void install()}
            className="inline-flex items-center gap-2 rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink"
          >
            <Smartphone className="h-4 w-4" /> Install Anniefy
          </button>
        ) : (
          <p className="flex gap-2 text-xs leading-relaxed text-fog">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
            Open Anniefy in Chrome or Edge and choose <span className="text-chalk">Install app</span> from the browser
            menu. On iPhone use Share → Add to Home Screen.
          </p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-fog">
          The Android build ships as a signed APK, with the same account and library as the website.
        </p>
      </Section>

      <Section
        title="App updates"
        description="Every build of Anniefy is published the moment it is ready, and a newer Android build installs over this one."
      >
        {!nativeBuild ? (
          <p className="text-sm leading-relaxed text-fog">
            This is the website: reload the tab, or reopen the installed app, and you are on the newest version.
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-fog">
              Installed build{' '}
              <span className="text-chalk">
                {buildNow ? `${buildNow.versionName} (${buildNow.versionCode})` : 'reading…'}
              </span>
            </p>
            {updateAvailable && buildNext ? (
              <a
                href={buildNext.apkUrl ?? undefined}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink"
              >
                <ArrowUpCircle className="h-4 w-4" /> Update to {buildNext.versionName}
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void checkForUpdates()}
                disabled={updateChecking}
                className="rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:border-mint/40 hover:text-chalk disabled:opacity-60"
              >
                {updateChecking ? 'Checking…' : 'Check for updates'}
              </button>
            )}
            {updateDetail ? <p className="text-xs leading-relaxed text-fog">{updateDetail}</p> : null}
            {updateAvailable && buildNext && !buildNext.apkUrl ? (
              <p className="text-xs leading-relaxed text-fog">
                The download is on the Anniefy releases page under the same tag as this app.
              </p>
            ) : null}
          </div>
        )}
      </Section>

      <Section
        title="Offline songs"
        description="Saved on this device. They keep playing with no connection, and the lock screen, headset and car controls keep working."
      >
        {offline.length === 0 ? (
          <p className="text-sm leading-relaxed text-fog">
            Nothing saved yet. Open a song’s ⋯ menu and choose{' '}
            <span className="text-chalk">Download for offline</span>. Songs that belong to YouTube’s own player stay
            online: Anniefy never copies another platform’s audio.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="mint">
                {offline.length} saved · {fmtBytes(offline.reduce((total, entry) => total + entry.bytes, 0))}
              </Badge>
              <button
                type="button"
                onClick={() => {
                  void clearDownloads();
                  notify('Downloads removed from this device');
                }}
                className="rounded-full border border-line px-4 py-2 text-sm text-fog transition hover:border-pink/40 hover:text-pink"
              >
                Remove all downloads
              </button>
            </div>
            <div className="mt-3 space-y-1">
              {offline.slice(0, 8).map((entry) => (
                <div key={entry.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-raised">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{entry.title}</span>
                    <span className="block truncate text-xs text-fog">
                      {entry.artist} · {fmtBytes(entry.bytes)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeDownload(entry.id)}
                    aria-label={`Remove ${entry.title} from this device`}
                    className="grid h-8 w-8 place-items-center rounded-full text-fog hover:text-pink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </Section>

      {user ? (
        <Section title="Profile" description="Shown across your library and playlists.">
          <div className="flex flex-wrap items-center gap-4">
            {user.avatar ? (
              <img src={user.avatar} alt="" className="h-16 w-16 rounded-full object-cover ring-2 ring-line" />
            ) : (
              <span className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-violet to-pink font-display text-lg font-bold text-ink">
                {user.name.slice(0, 2).toUpperCase()}
              </span>
            )}
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => onAvatar(event.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm transition hover:border-violet/40"
            >
              <Upload className="h-4 w-4" /> Change picture
            </button>
            {user.avatar ? (
              <button
                type="button"
                onClick={() => void updateProfile({ avatar: null })}
                className="text-sm text-fog hover:text-pink"
              >
                Remove
              </button>
            ) : null}
            <Badge tone={user.role === 'admin' ? 'violet' : 'muted'}>
              {user.role === 'admin' ? 'Administrator' : 'Listener'}
            </Badge>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">Display name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">Email</span>
              <input
                value={email}
                type="email"
                onChange={(event) => setEmail(event.target.value)}
                className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
              />
            </label>
          </div>
          {error ? <p className="mt-3 text-sm text-pink">{error}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setError(null);
                const problem = await updateProfile({ name, email });
                if (problem) setError(problem);
              }}
              className="rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink disabled:opacity-60"
            >
              Save profile
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-fog hover:text-chalk"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </Section>
      ) : (
        <Section
          title="Account"
          description={
            cloudEnabled
              ? 'Saved to your account, so any device picks up where you left off.'
              : 'Device-first: your library stays in this browser.'
          }
        >
          <div className="flex flex-wrap gap-2">
            <Link to="/signup" className="rounded-full bg-chalk px-5 py-2 text-sm font-semibold text-ink">
              Create a free account
            </Link>
            <Link to="/login" className="rounded-full border border-line px-5 py-2 text-sm">
              Sign in
            </Link>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-fog">
            {cloudEnabled
              ? 'Accounts are saved in the cloud: sign in with the same email on another device and your library comes with you.'
              : 'Accounts on this build are stored locally with PBKDF2-hashed passwords.'}
          </p>
        </Section>
      )}

      <Section
        title="Background"
        description="The colour wash behind the player. Saved on this device and remembered after a refresh."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {BACKGROUNDS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setBackground(preset.id);
                applyBackground(preset.id);
                notify(`${preset.label} background applied`);
              }}
              aria-pressed={background === preset.id}
              className={cn(
                'overflow-hidden rounded-2xl border text-left transition',
                background === preset.id
                  ? 'border-violet/70 bg-violet/10'
                  : 'border-line hover:border-violet/40',
              )}
            >
              <span
                className="block h-16 w-full bg-ink"
                style={{ backgroundImage: preset.blobs.join(', ') }}
                aria-hidden
              />
              <span className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{preset.label}</span>
                  <span className="block truncate text-[11px] text-fog">{preset.hint}</span>
                </span>
                {background === preset.id ? <CheckCircle2 className="h-4 w-4 shrink-0 text-mint" /> : null}
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="DJ voice"
        description="The DJ speaks with AssemblyAI's library voices, or with a voice cloned from a friend's recording you have permission to use."
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-xs font-medium text-fog">AssemblyAI API key</span>
            <input
              value={keyDraft}
              onChange={(event) => setKeyDraft(event.target.value)}
              type="password"
              autoComplete="off"
              placeholder={voiceKeySaved ? 'A key is already saved — paste a new one to replace it' : 'Paste your key'}
              className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
            />
          </label>
          <button
            type="button"
            disabled={!keyDraft.trim()}
            onClick={() => {
              setVoiceKey(keyDraft);
              setKeyDraft('');
              setVoiceKeySaved(true);
              notify('Neural DJ voice on');
            }}
            className="h-10 rounded-xl bg-chalk px-4 text-sm font-semibold text-ink disabled:opacity-40"
          >
            {voiceKeySaved ? 'Replace key' : 'Save key'}
          </button>
          {voiceKeySaved ? (
            <button
              type="button"
              onClick={() => {
                setVoiceKey(null);
                setKeyDraft('');
                setVoiceKeySaved(false);
                notify('Voice key removed');
              }}
              className="h-10 rounded-xl border border-line px-4 text-sm text-fog hover:text-pink"
            >
              Remove
            </button>
          ) : null}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-fog">
          {voiceKeySaved
            ? 'Saved in this browser only — it is never committed and never bundled with the site. Remove it any time to go back to the device voice.'
            : 'The key is stored in this browser, not in the app. Only the DJ’s spoken lines are sent to AssemblyAI; nothing else about you is.'}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-fog/80">
          Get a key from assemblyai.com → Dashboard → API keys. With it, the DJ can pick any of AssemblyAI's voices,
          and the panel below can clone a friend's voice straight into your account. When the app is hosted with{' '}
          <code className="text-mint">ASSEMBLYAI_API_KEY</code> set on the server, it voices the DJ without a key here.
        </p>

        <VoiceStudio />
      </Section>

      {user ? (
        <Section
          title="Password"
          description={
            cloudEnabled
              ? 'Your password is held by Supabase Auth — this device never stores it.'
              : 'Passwords are hashed with PBKDF2-SHA256, never stored in plain text.'
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">Current password</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fog">New password</span>
              <input
                type="password"
                value={nextPassword}
                onChange={(event) => setNextPassword(event.target.value)}
                autoComplete="new-password"
                className="h-10 w-full rounded-xl border border-line bg-ink px-3 text-sm outline-none focus:border-violet/50"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setError(null);
              const problem = await changePassword(currentPassword, nextPassword);
              if (problem) setError(problem);
              else {
                setCurrentPassword('');
                setNextPassword('');
              }
            }}
            className="mt-4 rounded-full border border-line px-4 py-2 text-sm disabled:opacity-60"
          >
            Update password
          </button>
        </Section>
      ) : null}

      <Section
        title="Spotify player"
        description="Play a song on your own Spotify account instead of handing it to YouTube — full length, no ads, no skip limit. Spotify is given the run of songs that follow, so its own player keeps going between tracks with the app in the background."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={spotifyPlayer.status === 'ready' ? 'mint' : 'muted'}>
            {SPOTIFY_PLAYER_LABEL[spotifyPlayer.status]}
          </Badge>
          <button
            type="button"
            onClick={() => {
              const next = !spotifyPlayer.enabled;
              setSpotifyPlayerEnabled(next);
              if (next) {
                if (spotify) void connectSpotifyPlayer();
                else notify('Connect Spotify below, then start the player.');
              }
            }}
            className="rounded-full border border-line px-4 py-2 text-sm hover:border-violet/40"
          >
            {spotifyPlayer.enabled ? 'Turn the Spotify player off' : 'Use the Spotify player'}
          </button>
          {spotifyPlayer.enabled && spotifyPlayer.status !== 'ready' ? (
            <button
              type="button"
              onClick={() => {
                if (!clientId) {
                  notify('Add a Spotify client id first — see docs/SPOTIFY.md.');
                  return;
                }
                if (!spotify) {
                  void beginSpotifyLogin().catch((problem: unknown) =>
                    notify(problem instanceof Error ? problem.message : 'Spotify sign-in failed.'),
                  );
                  return;
                }
                void connectSpotifyPlayer();
              }}
              className="rounded-full border border-mint/40 px-4 py-2 text-sm text-mint"
            >
              {spotify ? 'Start Spotify player' : 'Connect with Spotify'}
            </button>
          ) : null}
          {spotifyPlayer.status === 'ready' ? (
            <button
              type="button"
              onClick={() => {
                disconnectSpotifyPlayer();
                notify('Spotify player disconnected');
              }}
              className="text-sm text-fog hover:text-pink"
            >
              Disconnect device
            </button>
          ) : null}
        </div>
        {spotifyPlayer.message ? (
          <p className="mt-3 text-xs leading-relaxed text-fog">{spotifyPlayer.message}</p>
        ) : null}
        {spotifyPlayer.nowPlaying ? (
          <p className="mt-2 text-xs text-chalk">
            Spotify is playing {spotifyPlayer.nowPlaying.title} — {spotifyPlayer.nowPlaying.artist}
          </p>
        ) : null}
        <p className="mt-3 flex gap-2 text-xs leading-relaxed text-fog">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint" />
          This is Spotify’s own Web Playback SDK, streaming to your account: nothing is downloaded, proxied
          or re-hosted by Anniefy, and the device shows up as “Anniefy” in Spotify. It needs Spotify Premium —
          that subscription is what makes playback ad-free and skips unlimited. A free account is refused by
          Spotify, and the song then opens in the platform player that does hold the licence. Anniefy’s own
          downloads stay the best way to hear a set with the screen off.
        </p>
      </Section>

      <Section title="Spotify connection" description="Import playlist metadata and match it to playable independent uploads.">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={spotify ? 'mint' : 'muted'}>
            {spotify ? (
              <>
                <CheckCircle2 className="h-3 w-3" /> Session connected
              </>
            ) : (
              'Not connected'
            )}
          </Badge>
          <Link to="/import" className="rounded-full border border-line px-4 py-2 text-sm hover:border-violet/40">
            Import a playlist
          </Link>
          {spotify ? (
            <button
              type="button"
              onClick={() => {
                clearSpotifyToken();
                notify('Spotify session cleared');
              }}
              className="text-sm text-fog hover:text-pink"
            >
              Disconnect
            </button>
          ) : null}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-fog">
          Access tokens stay in this browser tab's session storage and are never committed. For a persistent
          connection, add a Spotify client id and the matching redirect URI — see
          <code className="text-mint"> docs/SPOTIFY.md</code>.
        </p>
      </Section>

      <Section
        title="Your data"
        description={
          cloudEnabled
            ? 'Your library is saved in your account and mirrored on this device.'
            : 'Everything is stored under your control in this browser.'
        }
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportLibrary}
            className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm hover:border-violet/40"
          >
            <Download className="h-4 w-4" /> Export library
          </button>
          <button
            type="button"
            onClick={clearHistory}
            className="rounded-full border border-line px-4 py-2 text-sm text-fog hover:text-chalk"
          >
            Clear history ({fmtCount(lib.history.length)})
          </button>
          <button
            type="button"
            onClick={clearSearches}
            className="rounded-full border border-line px-4 py-2 text-sm text-fog hover:text-chalk"
          >
            Clear searches
          </button>
          <button
            type="button"
            onClick={() => {
              usePlayer.getState().clearQueue();
              notify('Queue cleared');
            }}
            className="rounded-full border border-line px-4 py-2 text-sm text-fog hover:text-chalk"
          >
            Clear queue
          </button>
        </div>

        {user ? (
          <div className="mt-4 rounded-xl border border-pink/25 bg-pink/5 p-4">
            <p className="text-sm font-medium text-pink">Delete account</p>
            <p className="mt-1 text-xs text-fog">
              {cloudEnabled
                ? 'Removes your account and its library everywhere. This cannot be undone.'
                : 'Removes this account, its playlists, likes and history from this browser.'}
            </p>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    cloudEnabled
                      ? 'Delete your account and its library everywhere? This cannot be undone.'
                      : 'Delete this account and its library from this device?',
                  )
                ) {
                  void deleteAccount();
                }
              }}
              className="mt-3 inline-flex items-center gap-2 rounded-full border border-pink/40 px-4 py-2 text-sm text-pink"
            >
              <Trash2 className="h-4 w-4" /> Delete account
            </button>
          </div>
        ) : null}
      </Section>

      <Section title="Licensing and credits" description="Where the music comes from.">
        <div className="space-y-3 text-xs leading-relaxed text-fog">
          <p className="flex gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint" />
            Full tracks stream directly from the source that authorises them: Audius artist uploads, open-licence
            Internet Archive collections and Creative Commons Jamendo recordings. Each track row links back to the
            original page.
          </p>
          <p className="flex gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint" />
            Spotify is used for playlist metadata (titles, artists, artwork, links) with the listener's
            authorisation. The optional Spotify player streams through Spotify's own SDK to the listener's own
            account; Anniefy never re-hosts or proxies Spotify audio.
          </p>
          <p>
            Anniefy is an independent project and is not affiliated with Spotify, Audius, the Internet Archive,
            Jamendo or any rights holder. Music rights remain with the artists.
          </p>
          <Link to="/sources" className="inline-flex text-mint hover:underline">
            See every music source, its licence, playback permission and cost
          </Link>
        </div>
      </Section>
    </div>
  );
}
