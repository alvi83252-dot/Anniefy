/**
 * Anniefy ships twice: as the website (which refreshes itself on reload) and as
 * a signed Android APK. Every push to `main` publishes both, and each build gets
 * a new version code, so a phone can notice a newer APK and point the listener
 * at it. Nothing here downloads or installs anything on its own: Android only
 * lets the user install an app, so the app opens the download and the phone
 * asks.
 */

export interface BuildInfo {
  versionCode: number;
  versionName: string;
  /** Absolute download URL for the APK, when the channel publishes one. */
  apkUrl: string | null;
}

export interface UpdateCheck {
  available: boolean;
  current: BuildInfo;
  latest: BuildInfo;
}

/** Where published builds live. Override with VITE_UPDATE_CHANNEL. */
const DEFAULT_CHANNEL = 'https://alvi83252-dot.github.io/Anniefy/';

export function updateChannel(): string {
  const configured = (import.meta.env.VITE_UPDATE_CHANNEL as string | undefined)?.trim();
  const channel = configured && configured.length > 0 ? configured : DEFAULT_CHANNEL;
  return channel.endsWith('/') ? channel : `${channel}/`;
}

interface VersionManifest {
  versionCode?: unknown;
  versionName?: unknown;
  apk?: unknown;
}

/** Reads the `version.json` a publish writes next to the APK. */
export function parseVersionManifest(raw: unknown, channel: string = DEFAULT_CHANNEL): BuildInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const manifest = raw as VersionManifest;
  const versionCode = Number(manifest.versionCode);
  if (!Number.isFinite(versionCode) || versionCode <= 0) return null;

  const name = typeof manifest.versionName === 'string' ? manifest.versionName.trim() : '';
  let apkUrl: string | null = null;
  if (typeof manifest.apk === 'string' && manifest.apk.trim()) {
    try {
      apkUrl = new URL(manifest.apk.trim(), channel).toString();
    } catch {
      apkUrl = null;
    }
  }

  return {
    versionCode,
    versionName: name || String(versionCode),
    apkUrl,
  };
}

/** True when `latest` is a build the installed app does not have yet. */
export function isNewerBuild(current: BuildInfo, latest: BuildInfo): boolean {
  return latest.versionCode > current.versionCode;
}

/** The build installed on this phone, or null in a browser. */
export async function installedBuild(): Promise<BuildInfo | null> {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return null;

  const { App } = await import('@capacitor/app');
  const info = await App.getInfo();
  const versionCode = Number(info.build);
  if (!Number.isFinite(versionCode) || versionCode <= 0) return null;

  return { versionCode, versionName: info.version || String(versionCode), apkUrl: null };
}

/** Asks the publish channel for its newest build and compares it with this one. */
export async function checkForUpdate(
  current: BuildInfo | null,
  fetchImpl: typeof fetch = fetch,
): Promise<UpdateCheck | null> {
  if (!current) return null;

  const channel = updateChannel();
  const response = await fetchImpl(`${channel}version.json`, { cache: 'no-store' });
  if (!response.ok) return null;

  const latest = parseVersionManifest(await response.json(), channel);
  if (!latest) return null;

  return { available: isNewerBuild(current, latest), current, latest };
}
