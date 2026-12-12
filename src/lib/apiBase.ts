/**
 * Where the deployed functions (`api/…`) live.
 *
 * A build served by a host with functions answers on its own address, and that
 * is always tried first. GitHub Pages and the Android app shell serve static
 * files only, so `/api/…` there is the app's own HTML; the same request is then
 * sent to the project's public deployment, whose functions answer with CORS
 * open to any site. Nothing secret is involved: these endpoints return public
 * catalogue metadata, and playback stays in the rights holder's player.
 *
 * `VITE_PUBLIC_API_BASE` overrides the public host for a fork.
 */
const DEFAULT_PUBLIC_API_BASE = 'https://anniefy.vercel.app';

function publicBase(): string {
  const configured = (import.meta.env.VITE_PUBLIC_API_BASE as string | undefined)?.trim();
  return (configured && configured.length > 0 ? configured : DEFAULT_PUBLIC_API_BASE).replace(/\/+$/, '');
}

/** The same-host address first, then the public deployment. */
export function apiCandidates(path: string): string[] {
  const local = path.startsWith('/') ? path : `/${path}`;
  const remote = `${publicBase()}${local}`;
  return local === remote ? [local] : [local, remote];
}
