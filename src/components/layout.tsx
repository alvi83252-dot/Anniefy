import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Compass,
  Disc3,
  Globe2,
  Heart,
  History,
  Home,
  Library,
  ListMusic,
  LogIn,
  Plus,
  QrCode,
  Radio,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { toPathId } from '../lib/ids';
import { useApp } from '../store/app';
import { useDj } from '../store/dj';
import { Player } from './player';
import { RightRail } from './rightRail';
import { InstallBanner } from './installPrompt';
import { UpdateBanner } from './updateBanner';
import { AmbientGlow } from './ambientGlow';
import { EmbedDock } from './embedPlayer';
import { DjCaption } from './dj';
import { Cover } from './ui';
import { hideNativeSplash } from '../lib/nativeShell';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/discover', label: 'Discover', icon: Compass },
  { to: '/dj', label: 'DJ', icon: Radio },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/library', label: 'Your Library', icon: Library },
];

const SECONDARY = [
  { to: '/sources', label: 'Music sources', icon: Globe2 },
  { to: '/jam', label: 'Jam', icon: QrCode },
  { to: '/liked', label: 'Liked Songs', icon: Heart },
  { to: '/recent', label: 'Recently Played', icon: History },
  { to: '/albums', label: 'Albums', icon: Disc3 },
  { to: '/artists', label: 'Artists', icon: Users },
];

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="group flex items-center gap-2.5" aria-label="Anniefy home">
      <img
        src={`${import.meta.env.BASE_URL}logo.png`}
        alt="Anniefy logo"
        width={36}
        height={36}
        className="h-9 w-9 rounded-xl shadow-lg shadow-violet/30"
      />
      {compact ? null : (
        <span>
          <span className="block font-display text-lg font-bold leading-none tracking-tight">anniefy</span>
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.2em] text-fog">music, unfenced</span>
        </span>
      )}
    </Link>
  );
}

function SidebarSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    navigate(`/search?q=${encodeURIComponent(value.trim())}`);
    setValue('');
  };

  return (
    <form onSubmit={onSubmit} className="mt-5">
      <label className="relative block">
        <span className="sr-only">Search music</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fog" />
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Search songs, artists…"
          className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm outline-none transition placeholder:text-fog/70 focus:border-violet/50"
        />
      </label>
    </form>
  );
}

function Sidebar() {
  const navigate = useNavigate();
  const user = useApp((state) => state.user);
  const playlists = useApp((state) => state.lib.playlists);
  const createPlaylist = useApp((state) => state.createPlaylist);

  // The whole column scrolls: on a short laptop the nav, the playlists and the
  // footer together are taller than the viewport, and clipping them here is what
  // used to make the bottom of the sidebar unreachable.
  return (
    <aside className="scrollbar-none fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col overflow-y-auto overscroll-contain border-r border-line/60 bg-ink-2/50 px-4 pb-[calc(112px+env(safe-area-inset-bottom))] pt-5 backdrop-blur lg:flex">
      <Logo />
      <SidebarSearch />

      <nav className="mt-6 space-y-1">
        {NAV.map((item) => (
          <NavItem key={item.to} {...item} />
        ))}
      </nav>

      <div className="mt-6 flex items-center justify-between px-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-fog">Your playlists</p>
        <button
          type="button"
          onClick={() => {
            const id = createPlaylist();
            navigate(`/playlist/${toPathId(id)}`);
          }}
          aria-label="Create playlist"
          className="grid h-6 w-6 place-items-center rounded-full text-fog transition hover:text-chalk"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2 space-y-0.5 pb-2">
        {playlists.length === 0 ? (
          <p className="px-3 py-2 text-xs leading-relaxed text-fog">
            Playlists you create live here. They stay on this device.
          </p>
        ) : (
          playlists.map((playlist) => (
            <Link
              key={playlist.id}
              to={`/playlist/${toPathId(playlist.id)}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition hover:bg-raised"
            >
              <Cover src={playlist.cover} alt={playlist.name} className="h-8 w-8" rounded="rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{playlist.name}</span>
                <span className="block truncate text-[11px] text-fog">
                  {playlist.kind === 'user' ? 'Playlist' : playlist.provider}
                </span>
              </span>
            </Link>
          ))
        )}
      </div>

      <div className="mt-auto space-y-1 border-t border-line/60 pt-3">
        {SECONDARY.map((item) => (
          <NavItem key={item.to} {...item} />
        ))}
        <NavItem to="/settings" label="Settings" icon={Settings} />
        <Link
          to={user ? '/settings' : '/login'}
          className="mt-2 flex items-center gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 transition hover:border-violet/40"
        >
          {user ? (
            <>
              {user.avatar ? (
                <img src={user.avatar} alt="" className="h-8 w-8 rounded-full object-cover" />
              ) : (
                <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-violet to-pink text-xs font-semibold text-ink">
                  {user.name.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{user.name}</span>
                <span className="block truncate text-[11px] text-fog">
                  {user.role === 'admin' ? 'Administrator' : 'Listener'}
                </span>
              </span>
            </>
          ) : (
            <>
              <span className="grid h-8 w-8 place-items-center rounded-full bg-raised text-violet">
                <LogIn className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium">Sign in</span>
                <span className="block text-[11px] text-fog">Save your library</span>
              </span>
            </>
          )}
        </Link>
      </div>
    </aside>
  );
}

function NavItem({
  to,
  label,
  icon: Icon,
  end,
}: {
  to: string;
  label: string;
  icon: typeof Home;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition',
          isActive ? 'bg-raised text-chalk' : 'text-fog hover:bg-raised/60 hover:text-chalk',
        )
      }
    >
      <Icon className="h-4 w-4" />
      {label}
    </NavLink>
  );
}

function MobileTop() {
  const user = useApp((state) => state.user);
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line/60 bg-ink/85 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur lg:hidden">
      <Logo compact />
      <div className="flex items-center gap-2">
        <Link
          to="/jam"
          aria-label="Jam"
          className="grid h-9 w-9 place-items-center rounded-full border border-line text-fog"
        >
          <QrCode className="h-4 w-4" />
        </Link>
        <Link
          to="/search"
          aria-label="Search"
          className="grid h-9 w-9 place-items-center rounded-full border border-line text-fog"
        >
          <Search className="h-4 w-4" />
        </Link>
        <Link
          to={user ? '/settings' : '/login'}
          aria-label={user ? 'Your profile' : 'Sign in'}
          className="grid h-9 w-9 place-items-center rounded-full border border-line text-fog"
        >
          {user?.avatar ? (
            <img src={user.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
          ) : (
            <Users className="h-4 w-4" />
          )}
        </Link>
      </div>
    </header>
  );
}

function MobileNav() {
  const items = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/discover', label: 'Discover', icon: Compass },
    { to: '/dj', label: 'DJ', icon: Radio },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/library', label: 'Library', icon: Library },
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-ink-2/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="mx-auto flex w-full max-w-xl">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[10px] transition',
                isActive ? 'text-chalk' : 'text-fog',
              )
            }
          >
            <item.icon className="h-5 w-5" />
            {item.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

function Toast() {
  const toast = useApp((state) => state.toast);
  const dismiss = useApp((state) => state.dismissToast);
  if (!toast) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[95] flex justify-center px-4 lg:top-5">
      <div className="pointer-events-auto flex animate-rise items-center gap-3 rounded-full border border-line bg-surface/95 px-4 py-2.5 text-sm shadow-xl backdrop-blur">
        <ListMusic className="h-4 w-4 text-mint" />
        <span>{toast.message}</span>
        <button type="button" onClick={dismiss} aria-label="Dismiss message" className="text-fog hover:text-chalk">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function AppShell() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  useEffect(() => {
    hideNativeSplash();
  }, []);

  // A welcome once per session, on the first gesture — browsers refuse to speak
  // before one, and nobody wants to be greeted on every navigation.
  useEffect(() => {
    const key = 'anniefy:welcomed';
    const greet = () => {
      window.removeEventListener('pointerdown', greet);
      window.removeEventListener('keydown', greet);
      try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, '1');
      } catch {
        /* Private mode: greet once per page load. */
      }
      useDj.getState().welcome();
    };
    window.addEventListener('pointerdown', greet);
    window.addEventListener('keydown', greet);
    return () => {
      window.removeEventListener('pointerdown', greet);
      window.removeEventListener('keydown', greet);
    };
  }, []);

  return (
    <div className="min-h-dvh">
      <AmbientGlow />
      <Sidebar />
      <MobileTop />
      <div className="lg:pl-[248px] xl:pr-[340px]">
        <main className="mx-auto w-full max-w-[1440px] px-4 pb-[calc(172px+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:px-8 lg:pb-[136px] lg:pt-8 2xl:max-w-[1560px]">
          <div key={location.pathname} className="animate-fade">
            <Outlet />
          </div>
        </main>
      </div>
      <RightRail />
      <Player />
      <DjCaption />
      <InstallBanner />
      <UpdateBanner />
      <EmbedDock />
      <MobileNav />
      <Toast />
    </div>
  );
}
