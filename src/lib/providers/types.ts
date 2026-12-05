import type { Track } from '../../types';

/** Where a provider stands right now, as the UI should describe it. */
export type ProviderStatus = 'live' | 'needs-key' | 'needs-backend' | 'licence-required' | 'metadata-only' | 'unavailable';

/** How much of a recording the provider legally allows Anniefy to play. */
export type FullLengthStatus = 'verified' | 'provider-player' | 'metadata-only' | 'unverified';

/**
 * Everything a listener deserves to know before trusting a source: how big the
 * catalogue is, what it takes to use it, what playback is allowed, and what it
 * costs. `status()` is a function because a provider can become available when
 * the build supplies a key.
 */
export interface ProviderEntry {
  id: string;
  name: string;
  homepage: string;
  docsUrl: string | null;
  /** Provider-reported size. Estimates are labelled as such in the UI. */
  catalogue: string;
  access: string;
  playback: string;
  cost: string;
  licence: string;
  fullLength: FullLengthStatus;
  status: () => ProviderStatus;
  /** One-line summary shown on the source card. */
  summary: string;
  /** Caveats worth spelling out: CORS, attribution, rate limits, DRM. */
  notes: string[];
  /** True when Anniefy actually queries this source in the running app. */
  integrated: boolean;
}

export interface ProviderSearchOptions {
  limit?: number;
  page?: number;
  signal?: AbortSignal;
}

export interface ProviderSearchResult {
  tracks: Track[];
  /** Total matches the provider reports, when it reports one. */
  total: number | null;
}

export interface MusicProvider extends ProviderEntry {
  integrated: true;
  search: (query: string, options?: ProviderSearchOptions) => Promise<ProviderSearchResult>;
}

/** Per-source outcome of one unified search, shown under the results. */
export interface ProviderReport {
  id: string;
  name: string;
  status: ProviderStatus;
  tracks: number;
  total: number | null;
  ms: number;
  error: string | null;
}
