export type Source = 'audius' | 'local' | 'spotify';
export type RepeatMode = 'off' | 'all' | 'one';
export type Role = 'admin' | 'listener';

export interface Track {
  /** Stable app-wide id: `${source}:${sourceId}`. */
  id: string;
  source: Source;
  sourceId: string;
  title: string;
  artist: string;
  artistId: string | null;
  album: string | null;
  albumId: string | null;
  art: string | null;
  durationMs: number;
  genre: string | null;
  mood: string | null;
  year: string | null;
  /** Human-readable licence/attribution note shown in the UI. */
  license: string | null;
  attribution: string | null;
  /** Canonical page on the source platform. */
  permalink: string | null;
  /** External (non-playable) link, e.g. the Spotify page of an imported track. */
  externalUrl: string | null;
  /** Direct, browser-playable audio URL. Null when the track cannot be streamed here. */
  audioUrl: string | null;
  playable: boolean;
  /** True when `audioUrl` is an official 30-second preview rather than the full song. */
  preview?: boolean;
}

export interface Artist {
  id: string;
  source: Source;
  sourceId: string;
  name: string;
  avatar: string | null;
  cover: string | null;
  bio: string | null;
  followers: number;
  trackCount: number;
  permalink: string | null;
}

export type PlaylistKind = 'user' | 'audius' | 'imported';

export interface Playlist {
  id: string;
  name: string;
  description: string;
  cover: string | null;
  tracks: Track[];
  isPublic: boolean;
  ownerId: string | null;
  kind: PlaylistKind;
  provider: string;
  externalUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface HistoryEntry {
  track: Track;
  at: number;
}

export interface Account {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  role: Role;
  /** PBKDF2-SHA256 hash, never the password itself. */
  hash: string;
  salt: string;
  createdAt: number;
}

export interface LibraryData {
  liked: Track[];
  history: HistoryEntry[];
  playlists: Playlist[];
  following: Artist[];
}

export interface Submission {
  id: string;
  title: string;
  artist: string;
  audioUrl: string;
  artUrl: string;
  license: string;
  contact: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: number;
  reviewNote: string;
}

export interface Db {
  version: number;
  accounts: Account[];
  session: string | null;
  libraries: Record<string, LibraryData>;
  /** Tracks added by an administrator (approved uploads). */
  catalog: Track[];
  submissions: Submission[];
  recentSearches: string[];
}

export interface PlayerPrefs {
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
}
