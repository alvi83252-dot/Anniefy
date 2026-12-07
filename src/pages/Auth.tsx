import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Lock, Mail, User } from 'lucide-react';
import { useApp } from '../store/app';
import { Logo } from '../components/layout';
import {
  cloudAuthSettings,
  cloudEnabled,
  cloudResetPassword,
  cloudResendConfirmation,
} from '../lib/cloud';

export function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const mode = location.pathname === '/signup' ? 'signup' : 'login';
  const register = useApp((state) => state.register);
  const login = useApp((state) => state.login);
  const busy = useApp((state) => state.busy);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [sending, setSending] = useState(false);

  // Read the project's own setting, so the form can say what is actually
  // blocking a new account instead of blaming the password.
  useEffect(() => {
    if (!cloudEnabled) return;
    let alive = true;
    void cloudAuthSettings().then((settings) => {
      if (alive) setConfirmEmail(settings.confirmEmail);
    });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const problem = mode === 'signup' ? await register(email, password, name) : await login(email, password);
    if (problem) {
      setError(problem);
      return;
    }
    navigate('/library');
  };

  const mail = async (kind: 'reset' | 'confirm') => {
    if (!email.trim()) {
      setError('Enter your email address first.');
      return;
    }
    setError(null);
    setSending(true);
    try {
      const result =
        kind === 'reset' ? await cloudResetPassword(email) : await cloudResendConfirmation(email);
      if (result.error) setError(result.error);
      else setNotice(result.note ?? 'Check your inbox.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 py-4">
      <Link to="/" className="inline-flex items-center gap-2 text-sm text-fog hover:text-chalk">
        <ArrowLeft className="h-4 w-4" /> Keep listening as a guest
      </Link>

      <div className="rounded-3xl border border-line card-grad p-6 sm:p-8">
        <Logo />
        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight sm:text-3xl">
          {mode === 'signup' ? 'Create your free account' : 'Welcome back'}
        </h1>
        <p className="mt-2 text-sm text-fog">
          {mode === 'signup'
            ? 'Keep playlists, likes and history together. No card, no trial, no subscription.'
            : 'Sign in to pick up your library where you left it.'}
        </p>

        {confirmEmail ? (
          <p className="mt-4 rounded-xl border border-violet/30 bg-violet/5 px-3 py-2 text-xs leading-relaxed text-fog">
            This Supabase project still asks for <span className="text-chalk">email confirmation</span>. A new
            account only opens after its link is clicked — or turn{' '}
            <span className="text-chalk">Confirm email</span> off in Supabase → Authentication → Sign In /
            Providers → Email to sign in straight away.
          </p>
        ) : null}

        <form onSubmit={submit} className="mt-6 space-y-3">
          {mode === 'signup' ? (
            <label className="relative block">
              <span className="mb-1 block text-xs font-medium text-fog">Listener name</span>
              <User className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-fog" />
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="nickname"
                placeholder="Annemari"
                className="h-11 w-full rounded-xl border border-line bg-ink pl-10 pr-3 text-sm outline-none focus:border-violet/50"
              />
            </label>
          ) : null}

          <label className="relative block">
            <span className="mb-1 block text-xs font-medium text-fog">Email</span>
            <Mail className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-fog" />
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              className="h-11 w-full rounded-xl border border-line bg-ink pl-10 pr-3 text-sm outline-none focus:border-violet/50"
            />
          </label>

          <label className="relative block">
            <span className="mb-1 block text-xs font-medium text-fog">Password</span>
            <Lock className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-fog" />
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
              className="h-11 w-full rounded-xl border border-line bg-ink pl-10 pr-3 text-sm outline-none focus:border-violet/50"
            />
          </label>

          {error ? (
            <p className="rounded-xl border border-pink/30 bg-pink/5 px-3 py-2 text-sm text-pink">{error}</p>
          ) : null}
          {notice ? (
            <p className="rounded-xl border border-mint/30 bg-mint/5 px-3 py-2 text-sm text-mint">{notice}</p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet via-pink to-mint text-sm font-semibold text-ink transition hover:opacity-95 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {mode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
        </form>

        {cloudEnabled ? (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
            {mode === 'login' ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => void mail('reset')}
                className="text-fog hover:text-chalk disabled:opacity-50"
              >
                Forgot password?
              </button>
            ) : null}
            {confirmEmail ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => void mail('confirm')}
                className="text-fog hover:text-chalk disabled:opacity-50"
              >
                Resend confirmation email
              </button>
            ) : null}
          </div>
        ) : null}

        <p className="mt-4 text-center text-sm text-fog">
          {mode === 'signup' ? (
            <>
              Already here?{' '}
              <Link to="/login" className="text-violet hover:underline">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to Anniefy?{' '}
              <Link to="/signup" className="text-violet hover:underline">
                Create an account
              </Link>
            </>
          )}
        </p>

        <p className="mt-4 text-[11px] leading-relaxed text-fog/70">
          {cloudEnabled
            ? 'Your account is saved with your playlists, likes and history, so signing in on any device brings your library with you.'
            : 'Accounts are stored in this browser with PBKDF2-hashed passwords. The first account created on a device becomes the administrator for that device.'}
        </p>
      </div>
    </div>
  );
}
