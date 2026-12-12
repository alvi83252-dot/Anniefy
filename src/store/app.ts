import { create } from 'zustand';
import type { Account, Artist, Db, LibraryData, Playlist, Submission, Track, YoutubeMatch } from '../types';
import { GUEST_ID, activeLibrary, activeUser, emptyLibrary, loadDb, saveDb, type SaveStatus } from '../lib/db';
import { hashPassword, normalizeEmail, randomId, validateSignup, verifyPassword } from '../lib/auth';
import {
  cloudChangePassword,
  cloudDeleteAccount,
  cloudEnabled,
  cloudFlush,
  cloudPull,
  cloudQueuePush,
  cloudRestore,
  cloudSignIn,
  cloudSignOut,
  cloudSignUp,
  cloudStatus,
  cloudUpdateProfile,
  cloudWatch,
  stopWatch,
  subscribeSync,
  type CloudUser,
  type SyncStatus,
} from '../lib/cloud';

interface Toast {
  id: string;
  message: string;
}

interface SelectionInput {
  title: string;
  artist: string;
  audioUrl: string;
  artUrl?: string;
  license: string;
  contact: string;
  note: string;
  genre?: string;
}

export interface AppState {
  db: Db;
  user: Account | null;
  lib: LibraryData;
  busy: boolean;
  toast: Toast | null;
  /** What the account backend is doing, shown in Settings. */
  sync: SyncStatus;

  register: (email: string, password: string, name: string) => Promise<string | null>;
  login: (email: string, password: string) => Promise<string | null>;
  logout: () => void;
  /** Restores the saved cloud session, so a sign-in survives closing the app. */
  initAuth: () => Promise<void>;
  updateProfile: (patch: { name?: string; avatar?: string | null; email?: string }) => Promise<string | null>;
  changePassword: (current: string, next: string) => Promise<string | null>;
  deleteAccount: () => Promise<void>;

  toggleLike: (track: Track) => void;
  isLiked: (id: string) => boolean;
  recordPlay: (track: Track) => void;
  clearHistory: () => void;

  createPlaylist: (name?: string, tracks?: Track[]) => string;
  updatePlaylist: (
    id: string,
    patch: Partial<Pick<Playlist, 'name' | 'description' | 'isPublic' | 'cover'>> & { tracks?: Track[] },
  ) => void;
  deletePlaylist: (id: string) => void;
  addTracksToPlaylist: (id: string, tracks: Track[]) => number;
  removeTrackFromPlaylist: (id: string, trackId: string) => void;
  reorderPlaylist: (id: string, from: number, to: number) => void;
  saveImportedPlaylist: (playlist: Playlist) => void;
  /** Stores a corrected YouTube match on every copy of one song. */
  setTrackYoutube: (id: string, patch: { youtube: YoutubeMatch | null; matchNote?: string | null }) => void;

  toggleFollow: (artist: Artist) => void;
  isFollowing: (id: string) => boolean;

  addSearch: (query: string) => void;
  clearSearches: () => void;

  addCatalogTrack: (track: Track) => void;
  editCatalogTrack: (id: string, patch: Partial<Pick<Track, 'title' | 'artist' | 'art' | 'genre' | 'license'>>) => void;
  removeCatalogTrack: (id: string) => void;
  submitSelection: (input: SelectionInput) => void;
  reviewSubmission: (id: string, status: 'approved' | 'rejected', note?: string) => void;

  notify: (message: string) => void;
  dismissToast: () => void;
}

const initial = loadDb();

/**
 * Cloud accounts keep no password hash on the device: Supabase Auth owns the
 * credential and the session token. Local accounts (hash present) stay exactly
 * as they were — on this device only.
 */
function isCloudAccount(account: Account | null): boolean {
  return cloudEnabled && account !== null && account.hash === '';
}

/** Makes the signed-in cloud user a first-class account in the local store. */
function adoptCloudUser(db: Db, user: CloudUser): Account {
  const existing = db.accounts.find((entry) => entry.id === user.id);
  const account: Account = {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: user.avatar,
    role: user.role,
    hash: '',
    salt: '',
    createdAt: existing?.createdAt ?? Date.now(),
  };
  db.accounts = existing
    ? db.accounts.map((entry) => (entry.id === user.id ? account : entry))
    : [...db.accounts, account];
  db.libraries[user.id] = db.libraries[user.id] ?? emptyLibrary();
  return account;
}

/** Queues the signed-in listener's library for the cloud. */
function pushCloud(db: Db): void {
  if (!cloudEnabled || !db.session) return;
  const account = db.accounts.find((entry) => entry.id === db.session) ?? null;
  if (!isCloudAccount(account)) return;
  const lib = db.libraries[db.session] ?? emptyLibrary();
  cloudQueuePush(db.session, {
    ...lib,
    recentSearches: db.recentSearches,
    catalog: db.catalog,
    submissions: db.submissions,
  });
}

/**
 * Merges the cloud copy of a library with the one on this device, so signing in
 * on a second phone never drops what the first one saved.
 */
/** Adds whatever the other device has, without dropping the local copies. */
function mergeById<T extends { id: string }>(target: T[], extra: T[]): T[] {
  const seen = new Set(target.map((entry) => entry.id));
  return [...target, ...extra.filter((entry) => !seen.has(entry.id))];
}

async function hydrateFromCloud(db: Db, user: CloudUser): Promise<Db> {
  const remote = await cloudPull(user.id);
  const local = db.libraries[user.id] ?? emptyLibrary();
  db.libraries[user.id] = remote
    ? mergeLibraries(
        {
          liked: remote.liked,
          history: remote.history,
          playlists: remote.playlists,
          following: remote.following,
        },
        local,
      )
    : local;
  if (remote) {
    db.catalog = mergeById(db.catalog, remote.catalog);
    db.submissions = mergeById(db.submissions, remote.submissions);
    db.recentSearches = [...remote.recentSearches, ...db.recentSearches]
      .filter(
        (entry, index, all) =>
          all.findIndex((other) => other.toLowerCase() === entry.toLowerCase()) === index,
      )
      .slice(0, 10);
  }
  return db;
}

function persist(db: Db): SaveStatus {
  return saveDb(db);
}

function libraryKey(db: Db): string {
  return db.session && db.libraries[db.session] ? db.session : GUEST_ID;
}

function withLibrary(db: Db, mutate: (lib: LibraryData) => void): Db {
  const next = structuredClone(db);
  const key = libraryKey(next);
  const lib = next.libraries[key] ?? emptyLibrary();
  mutate(lib);
  next.libraries[key] = lib;
  return next;
}

function mergeLibraries(target: LibraryData, source: LibraryData): LibraryData {
  const liked = [...target.liked];
  for (const track of source.liked) if (!liked.some((entry) => entry.id === track.id)) liked.push(track);
  const history = [...target.history, ...source.history].sort((a, b) => b.at - a.at).slice(0, 300);
  const playlists = [...target.playlists];
  for (const playlist of source.playlists) {
    const at = playlists.findIndex((entry) => entry.id === playlist.id);
    if (at === -1) playlists.push(playlist);
    else if (playlist.updatedAt > playlists[at].updatedAt) playlists[at] = playlist;
  }
  const following = [...target.following];
  for (const artist of source.following) if (!following.some((entry) => entry.id === artist.id)) following.push(artist);
  return { liked, history, playlists, following };
}

let toastTimer: number | undefined;

export const useApp = create<AppState>((set, get) => {
  const commit = (next: Db, push = true) => {
    const status = persist(next);
    set({ db: next, user: activeUser(next), lib: activeLibrary(next) });
    if (push) pushCloud(next);
    if (status === 'trimmed') {
      notify('Device storage is tight — older history was trimmed so your account and playlists stay saved.');
    } else if (status === 'failed') {
      notify('This browser is out of storage, so changes may not survive a refresh.');
    }
  };

  const notify = (message: string) => {
    const toast = { id: randomId('t'), message };
    set({ toast });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (get().toast?.id === toast.id) set({ toast: null });
    }, 3200);
  };

  let stopRemote: (() => void) | null = null;

  const stopWatching = () => {
    stopRemote?.();
    stopRemote = null;
    stopWatch();
  };

  /**
   * Mirrors a write made on another device: the stored row is the truth, and it
   * replaces the local copy without being pushed back (that would loop).
   */
  const watchRemote = (user: CloudUser) => {
    stopWatching();
    stopRemote = cloudWatch(user.id, (remote) => {
      if (get().db.session !== user.id) return;
      const db = structuredClone(get().db);
      db.libraries[user.id] = {
        liked: remote.liked,
        history: remote.history,
        playlists: remote.playlists,
        following: remote.following,
      };
      db.catalog = remote.catalog;
      db.submissions = remote.submissions;
      db.recentSearches = remote.recentSearches;
      commit(db, false);
    });
  };

  return {
    db: initial,
    user: activeUser(initial),
    lib: activeLibrary(initial),
    busy: false,
    toast: null,
    sync: cloudStatus(),

    initAuth: async () => {
      if (!cloudEnabled) return;
      let user: CloudUser | null = null;
      try {
        user = await cloudRestore();
      } catch {
        return;
      }
      if (!user) return;
      const db = await hydrateFromCloud(structuredClone(get().db), user);
      adoptCloudUser(db, user);
      db.session = user.id;
      commit(db);
      watchRemote(user);
    },

    register: async (email, password, name) => {
      const problem = validateSignup(email, password, name);
      if (problem) return problem;
      set({ busy: true });
      try {
        const cleanEmail = normalizeEmail(email);
        if (cloudEnabled) {
          const result = await cloudSignUp(cleanEmail, password, name.trim());
          if (result.error) {
            // Supabase made the account but still wants the inbox step. Keep the
            // guest library ready on it, so confirming loses nothing.
            if (result.pending) {
              const db = structuredClone(get().db);
              adoptCloudUser(db, result.pending);
              db.libraries[result.pending.id] = mergeLibraries(
                db.libraries[result.pending.id] ?? emptyLibrary(),
                db.libraries[GUEST_ID] ?? emptyLibrary(),
              );
              commit(db);
            }
            return result.error;
          }
          if (!result.data) return 'Could not create the account. Try again.';
          const user = result.data;
          const db = structuredClone(get().db);
          const guest = db.libraries[GUEST_ID] ?? emptyLibrary();
          const carried =
            guest.liked.length + guest.history.length + guest.playlists.length + guest.following.length > 0;
          adoptCloudUser(db, user);
          if (carried) {
            db.libraries[user.id] = mergeLibraries(db.libraries[user.id] ?? emptyLibrary(), guest);
            db.libraries[GUEST_ID] = emptyLibrary();
          }
          db.session = user.id;
          commit(db);
          await cloudFlush();
          watchRemote(user);
          notify(`Welcome to Anniefy, ${user.name.split(' ')[0]}.`);
          return null;
        }
        if (get().db.accounts.some((account) => account.email === cleanEmail)) {
          return 'An account with that email already exists on this device.';
        }
        const { hash, salt } = await hashPassword(password);
        const db = structuredClone(get().db);
        const account: Account = {
          id: randomId('u_'),
          email: cleanEmail,
          name: name.trim(),
          avatar: null,
          role: db.accounts.length === 0 ? 'admin' : 'listener',
          hash,
          salt,
          createdAt: Date.now(),
        };
        const guest = db.libraries[GUEST_ID] ?? emptyLibrary();
        const inherited =
          guest.liked.length + guest.history.length + guest.playlists.length + guest.following.length > 0
            ? mergeLibraries(emptyLibrary(), guest)
            : emptyLibrary();
        db.accounts.push(account);
        db.libraries[account.id] = inherited;
        db.libraries[GUEST_ID] = emptyLibrary();
        db.session = account.id;
        commit(db);
        notify(`Welcome to Anniefy, ${account.name.split(' ')[0]}.`);
        return null;
      } finally {
        set({ busy: false });
      }
    },

    login: async (email, password) => {
      const cleanEmail = normalizeEmail(email);
      set({ busy: true });
      try {
        if (cloudEnabled) {
          const result = await cloudSignIn(cleanEmail, password);
          if (result.error || !result.data) {
            // An account that already exists on this device, with the password
            // typed here, is moved into the cloud instead of being locked out of
            // it — that is what "wrong password" means after cloud sync is on.
            const local = get().db.accounts.find(
              (entry) => entry.email === cleanEmail && entry.hash !== '',
            );
            if (local && (await verifyPassword(password, local.hash, local.salt))) {
              const upgrade = await cloudSignUp(cleanEmail, password, local.name);
              if (upgrade.data) {
                const db = await hydrateFromCloud(structuredClone(get().db), upgrade.data);
                adoptCloudUser(db, upgrade.data);
                db.libraries[upgrade.data.id] = mergeLibraries(
                  db.libraries[upgrade.data.id] ?? emptyLibrary(),
                  db.libraries[local.id] ?? emptyLibrary(),
                );
                db.session = upgrade.data.id;
                commit(db);
                watchRemote(upgrade.data);
                notify(`Signed in as ${upgrade.data.name} — your library is now in your account.`);
                return null;
              }
              if (upgrade.code === 'needs-confirmation') {
                const db = structuredClone(get().db);
                if (upgrade.pending) {
                  adoptCloudUser(db, upgrade.pending);
                  db.libraries[upgrade.pending.id] = mergeLibraries(
                    db.libraries[upgrade.pending.id] ?? emptyLibrary(),
                    db.libraries[local.id] ?? emptyLibrary(),
                  );
                }
                db.session = local.id;
                commit(db);
                notify('Signed in on this device — cloud sync starts once the account is confirmed.');
                return null;
              }
              if (upgrade.error) return upgrade.error;
            }
            return result.error ?? 'Could not sign in. Try again.';
          }
          const user = result.data;
          const db = await hydrateFromCloud(structuredClone(get().db), user);
          adoptCloudUser(db, user);
          db.session = user.id;
          commit(db);
          watchRemote(user);
          notify(`Signed in as ${user.name}.`);
          return null;
        }
        const account = get().db.accounts.find((entry) => entry.email === cleanEmail);
        if (!account) return 'No account with that email on this device.';
        const ok = await verifyPassword(password, account.hash, account.salt);
        if (!ok) return 'That password does not match.';
        const db = structuredClone(get().db);
        db.session = account.id;
        db.libraries[account.id] = db.libraries[account.id] ?? emptyLibrary();
        commit(db);
        notify(`Signed in as ${account.name}.`);
        return null;
      } finally {
        set({ busy: false });
      }
    },

    logout: () => {
      const user = get().user;
      const db = structuredClone(get().db);
      db.session = null;
      commit(db);
      if (isCloudAccount(user)) {
        stopWatching();
        // Save what is queued before the session token goes away.
        void (async () => {
          await cloudFlush();
          await cloudSignOut();
        })();
      }
      notify('Signed out — your library is saved.');
    },

    updateProfile: async (patch) => {
      const user = get().user;
      if (!user) return 'Sign in to edit your profile.';
      if (isCloudAccount(user)) {
        if (patch.name !== undefined && patch.name.trim().length < 2) {
          return 'Choose a name with at least 2 characters.';
        }
        if (patch.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(patch.email))) {
          return 'Enter a valid email address.';
        }
        set({ busy: true });
        try {
          const result = await cloudUpdateProfile({
            name: patch.name,
            avatar: patch.avatar,
            email: patch.email,
          });
          if (result.error) return result.error;
          const db = structuredClone(get().db);
          const account = db.accounts.find((entry) => entry.id === user.id);
          if (account) {
            if (patch.name !== undefined) account.name = patch.name.trim();
            if (patch.avatar !== undefined) account.avatar = patch.avatar;
          }
          commit(db);
          notify(result.note ?? 'Profile updated.');
          return null;
        } finally {
          set({ busy: false });
        }
      }
      const db = structuredClone(get().db);
      const account = db.accounts.find((entry) => entry.id === user.id);
      if (!account) return 'Account not found.';
      if (patch.email !== undefined) {
        const email = normalizeEmail(patch.email);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return 'Enter a valid email address.';
        if (db.accounts.some((entry) => entry.id !== account.id && entry.email === email)) {
          return 'That email is already used on this device.';
        }
        account.email = email;
      }
      if (patch.name !== undefined) {
        if (patch.name.trim().length < 2) return 'Choose a name with at least 2 characters.';
        account.name = patch.name.trim();
      }
      if (patch.avatar !== undefined) account.avatar = patch.avatar;
      commit(db);
      notify('Profile updated.');
      return null;
    },

    changePassword: async (current, next) => {
      const user = get().user;
      if (!user) return 'Sign in first.';
      if (isCloudAccount(user)) {
        const invalid = validateSignup(user.email, next, user.name);
        if (invalid) return invalid;
        set({ busy: true });
        try {
          const result = await cloudChangePassword(current, next);
          if (result.error) return result.error;
          notify('Password changed.');
          return null;
        } finally {
          set({ busy: false });
        }
      }
      if (!(await verifyPassword(current, user.hash, user.salt))) return 'Your current password is incorrect.';
      const problem = validateSignup(user.email, next, user.name);
      if (problem) return problem;
      const { hash, salt } = await hashPassword(next);
      const db = structuredClone(get().db);
      const account = db.accounts.find((entry) => entry.id === user.id);
      if (!account) return 'Account not found.';
      account.hash = hash;
      account.salt = salt;
      commit(db);
      notify('Password changed.');
      return null;
    },

    deleteAccount: async () => {
      const user = get().user;
      if (!user) return;
      if (isCloudAccount(user)) {
        set({ busy: true });
        stopWatching();
        try {
          const result = await cloudDeleteAccount();
          if (result.error) {
            notify(result.error);
            return;
          }
        } finally {
          set({ busy: false });
        }
      }
      const db = structuredClone(get().db);
      db.accounts = db.accounts.filter((account) => account.id !== user.id);
      delete db.libraries[user.id];
      db.session = null;
      commit(db);
      notify('Account and its library deleted.');
    },

    toggleLike: (track) => {
      const next = withLibrary(get().db, (lib) => {
        const exists = lib.liked.some((entry) => entry.id === track.id);
        lib.liked = exists ? lib.liked.filter((entry) => entry.id !== track.id) : [track, ...lib.liked];
      });
      commit(next);
      notify(get().lib.liked.some((entry) => entry.id === track.id) ? 'Removed from Liked Songs' : 'Added to Liked Songs');
    },

    isLiked: (id) => get().lib.liked.some((track) => track.id === id),

    recordPlay: (track) => {
      const next = withLibrary(get().db, (lib) => {
        const last = lib.history[0];
        if (last && last.track.id === track.id && Date.now() - last.at < 1000 * 60 * 20) return;
        lib.history = [{ track, at: Date.now() }, ...lib.history.filter((entry) => entry.track.id !== track.id)].slice(0, 250);
      });
      commit(next);
    },

    clearHistory: () => {
      commit(withLibrary(get().db, (lib) => { lib.history = []; }));
      notify('Listening history cleared.');
    },

    createPlaylist: (name, tracks) => {
      const now = Date.now();
      const playlist: Playlist = {
        id: randomId('pl_'),
        name: name?.trim() || `My playlist #${get().lib.playlists.length + 1}`,
        description: '',
        cover: tracks?.find((track) => track.art)?.art ?? null,
        tracks: tracks ? [...tracks] : [],
        isPublic: false,
        ownerId: get().user?.id ?? GUEST_ID,
        kind: 'user',
        provider: 'Your library',
        externalUrl: null,
        createdAt: now,
        updatedAt: now,
      };
      commit(withLibrary(get().db, (lib) => { lib.playlists = [playlist, ...lib.playlists]; }));
      return playlist.id;
    },

    updatePlaylist: (id, patch) => {
      commit(
        withLibrary(get().db, (lib) => {
          const playlist = lib.playlists.find((entry) => entry.id === id);
          if (!playlist) return;
          if (patch.name !== undefined) playlist.name = patch.name.trim().slice(0, 80) || playlist.name;
          if (patch.description !== undefined) playlist.description = patch.description.slice(0, 400);
          if (patch.isPublic !== undefined) playlist.isPublic = patch.isPublic;
          if (patch.cover !== undefined) playlist.cover = patch.cover;
          // Saving the songs that were matched to open uploads makes the next
          // press instant and keeps the playlist page honest about what plays.
          if (patch.tracks !== undefined) {
            playlist.tracks = patch.tracks;
            playlist.updatedAt = Date.now();
          }
          playlist.updatedAt = Date.now();
        }),
      );
    },

    deletePlaylist: (id) => {
      commit(withLibrary(get().db, (lib) => { lib.playlists = lib.playlists.filter((entry) => entry.id !== id); }));
      notify('Playlist deleted.');
    },

    addTracksToPlaylist: (id, tracks) => {
      let added = 0;
      commit(
        withLibrary(get().db, (lib) => {
          const playlist = lib.playlists.find((entry) => entry.id === id);
          if (!playlist) return;
          const existing = new Set(playlist.tracks.map((track) => track.id));
          for (const track of tracks) {
            if (existing.has(track.id)) continue;
            playlist.tracks.push(track);
            existing.add(track.id);
            added += 1;
          }
          playlist.cover = playlist.cover ?? tracks.find((track) => track.art)?.art ?? null;
          playlist.updatedAt = Date.now();
        }),
      );
      if (added > 0) notify(`${added} ${added === 1 ? 'track' : 'tracks'} added`);
      return added;
    },

    removeTrackFromPlaylist: (id, trackId) => {
      commit(
        withLibrary(get().db, (lib) => {
          const playlist = lib.playlists.find((entry) => entry.id === id);
          if (!playlist) return;
          playlist.tracks = playlist.tracks.filter((track) => track.id !== trackId);
          playlist.updatedAt = Date.now();
        }),
      );
    },

    reorderPlaylist: (id, from, to) => {
      commit(
        withLibrary(get().db, (lib) => {
          const playlist = lib.playlists.find((entry) => entry.id === id);
          if (!playlist || from === to) return;
          if (from < 0 || from >= playlist.tracks.length || to < 0 || to >= playlist.tracks.length) return;
          const [moved] = playlist.tracks.splice(from, 1);
          playlist.tracks.splice(to, 0, moved);
          playlist.updatedAt = Date.now();
        }),
      );
    },

    saveImportedPlaylist: (playlist) => {
      commit(
        withLibrary(get().db, (lib) => {
          lib.playlists = [playlist, ...lib.playlists.filter((entry) => entry.id !== playlist.id)];
        }),
      );
      notify(`“${playlist.name}” added to your library.`);
    },

    setTrackYoutube: (id, patch) => {
      const db = structuredClone(get().db);
      const apply = (track: Track): Track => ({ ...track, ...patch });
      for (const library of Object.values(db.libraries)) {
        library.playlists = library.playlists.map((playlist) => ({
          ...playlist,
          tracks: playlist.tracks.map((track) => (track.id === id ? apply(track) : track)),
        }));
        library.liked = library.liked.map((track) => (track.id === id ? apply(track) : track));
        library.history = library.history.map((entry) =>
          entry.track.id === id ? { ...entry, track: apply(entry.track) } : entry,
        );
      }
      db.catalog = db.catalog.map((track) => (track.id === id ? apply(track) : track));
      commit(db);
      notify(patch.youtube ? 'YouTube match saved.' : 'YouTube match removed.');
    },

    toggleFollow: (artist) => {
      const following = get().lib.following.some((entry) => entry.id === artist.id);
      commit(
        withLibrary(get().db, (lib) => {
          lib.following = following
            ? lib.following.filter((entry) => entry.id !== artist.id)
            : [artist, ...lib.following];
        }),
      );
      notify(following ? `Unfollowed ${artist.name}` : `Following ${artist.name}`);
    },

    isFollowing: (id) => get().lib.following.some((artist) => artist.id === id),

    addSearch: (query) => {
      const value = query.trim();
      if (!value) return;
      const db = structuredClone(get().db);
      db.recentSearches = [value, ...db.recentSearches.filter((entry) => entry.toLowerCase() !== value.toLowerCase())].slice(0, 10);
      commit(db);
    },

    clearSearches: () => {
      const db = structuredClone(get().db);
      db.recentSearches = [];
      commit(db);
    },

    addCatalogTrack: (track) => {
      const db = structuredClone(get().db);
      db.catalog = [track, ...db.catalog];
      commit(db);
      notify(`“${track.title}” is now live in the catalogue.`);
    },

    editCatalogTrack: (id, patch) => {
      const db = structuredClone(get().db);
      const track = db.catalog.find((entry) => entry.id === id);
      if (!track) return;
      Object.assign(track, patch);
      commit(db);
      notify('Track metadata updated.');
    },

    removeCatalogTrack: (id) => {
      const db = structuredClone(get().db);
      db.catalog = db.catalog.filter((track) => track.id !== id);
      commit(db);
      notify('Track removed from the catalogue.');
    },

    submitSelection: (input) => {
      let url: URL | null = null;
      try {
        url = new URL(input.audioUrl);
      } catch {
        url = null;
      }
      if (!url || !['http:', 'https:'].includes(url.protocol)) {
        notify('Use a direct https link to an audio file.');
        return;
      }
      if (!input.license.trim()) {
        notify('Describe the licence or permission you hold.');
        return;
      }
      const submission: Submission = {
        id: randomId('s_'),
        title: input.title.trim(),
        artist: input.artist.trim(),
        audioUrl: input.audioUrl.trim(),
        artUrl: input.artUrl?.trim() ?? '',
        license: input.license.trim(),
        contact: input.contact.trim(),
        note: input.note.trim(),
        status: 'pending',
        submittedAt: Date.now(),
        reviewNote: '',
      };
      const db = structuredClone(get().db);
      db.submissions = [submission, ...db.submissions];
      commit(db);
      notify('Submission received — an administrator will review it.');
    },

    reviewSubmission: (id, status, note) => {
      const db = structuredClone(get().db);
      const submission = db.submissions.find((entry) => entry.id === id);
      if (!submission) return;
      submission.status = status;
      submission.reviewNote = note ?? '';
      if (status === 'approved') {
        const track: Track = {
          id: `local:${submission.id}`,
          source: 'local',
          sourceId: submission.id,
          title: submission.title,
          artist: submission.artist,
          artistId: null,
          album: null,
          albumId: null,
          art: submission.artUrl || null,
          durationMs: 0,
          genre: null,
          mood: null,
          year: null,
          license: submission.license,
          attribution: submission.artist,
          permalink: null,
          externalUrl: null,
          audioUrl: submission.audioUrl,
          playable: true,
        };
        db.catalog = [track, ...db.catalog.filter((entry) => entry.id !== track.id)];
      }
      commit(db);
      notify(status === 'approved' ? 'Approved and published.' : 'Submission rejected.');
    },

    notify,
    dismissToast: () => set({ toast: null }),
  };
});

// Save progress from the cloud client drives the Settings indicator.
subscribeSync((next) => useApp.setState({ sync: next }));

export function playableOf(tracks: readonly Track[]): Track[] {
  return tracks.filter((track) => track.playable);
}
