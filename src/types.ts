export type Source =
  | 'audius'
  | 'audiometa'
  | 'deezer'
  | 'archive'
  | 'commons'
  | 'jamendo'
  | 'ccmixter'
  | 'local'
  | 'spotify'
  | 'youtube'
  | 'ytmusic';
export type RepeatMode = 'off' | 'all' | 'one';
/**
 * How much of the recording a result represents. `full` is a whole authorised
 * stream, `preview` is an excerpt the provider permits, and `external` means the
 * song only plays in the platform that owns it. Never label a preview as full.
 */
export type StreamKind = 'full' | 'preview' | 'external';
export type Role = 'admin' | 'listener';

/**
 * The YouTube upload a metadata-only song was matched to. Only the video id is
 * used: YouTube's official player loads it, and Anniefy never touches the audio.
 */
export interface YoutubeMatch {
  videoId: string;
  title: string;
  artist: string;
  art: string | null;
  durationMs: number;
  /** A word such as "remix" or "live" that marks a different recording. */
  variant: string | null;
}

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
  /** Defaults to `full` for playable tracks and `external` otherwise. */
  streamKind?: StreamKind;
  /** Provider popularity, 0–1. Used only to rank search results. */
  popularity?: number | null;
  /** YouTube upload this song plays in, when it was matched to one. */
  youtube?: YoutubeMatch | null;
  /** Why a song has no YouTube match, shown instead of a fake success. */
  matchNote?: string | null;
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
