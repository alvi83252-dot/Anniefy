import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { completeSpotifyLogin } from '../lib/spotify';
import { Empty } from '../components/ui';

export function CallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    completeSpotifyLogin(window.location.search)
      .then((ok) => {
        if (!alive) return;
        if (ok) navigate('/import', { replace: true });
        else setError('Spotify sign-in was cancelled. You can paste a token instead.');
      })
      .catch((problem: unknown) => {
        if (alive) setError(problem instanceof Error ? problem.message : 'Spotify sign-in failed.');
      });
    return () => {
      alive = false;
    };
  }, [navigate]);

  return (
    <div className="mx-auto max-w-md py-10">
      {error ? (
        <Empty
          title="Could not connect Spotify"
          message={error}
          action={
            <Link to="/import" className="rounded-full border border-line px-4 py-2 text-sm">
              Back to import
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col items-center gap-3 text-fog">
          <Loader2 className="h-6 w-6 animate-spin text-violet" />
          <p className="text-sm">Finishing the Spotify connection…</p>
        </div>
      )}
    </div>
  );
}

export function NotFoundPage() {
  return (
    <Empty
      title="This page went off-grid"
      message="The link may be old, or the playlist lives on another device. Everything else is still playing."
      action={
        <Link to="/" className="rounded-full bg-chalk px-5 py-2.5 text-sm font-semibold text-ink">
          Back to Home
        </Link>
      }
    />
  );
}
