import { useState } from 'react';
import type { FormEvent, InputHTMLAttributes } from 'react';
import { CheckCircle2 } from 'lucide-react';

import { getSupabase } from '~/client/auth/session';
import { Button } from '~/client/components/ui/Button';
import { cn } from '~/client/lib/format';

export type AuthMode = 'sign-in' | 'sign-up';

/** The Google + email/password sign-in card, reusable across pages and modals. */
export function AuthForm({
  oauthRedirectTo,
  onModeChange,
}: {
  /** Where Google OAuth should return after completing. Defaults to the current URL. */
  oauthRedirectTo?: string;
  /** Called whenever the user switches the sign-in/sign-up toggle. */
  onModeChange?: (mode: AuthMode) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'idle' | 'working' | 'email-sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    onModeChange?.(next);
  };

  const handleGoogle = async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: oauthRedirectTo ?? window.location.href },
    });
    if (error) setError(error.message);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const supabase = getSupabase();
    if (!supabase) return;
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter both an email and a password.');
      return;
    }
    setStatus('working');
    if (mode === 'sign-in') {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setError(friendlyAuthError(error));
        setStatus('idle');
      }
    } else {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) {
        setError(friendlyAuthError(error));
        setStatus('idle');
      } else if (!data.session) {
        setStatus('email-sent');
      }
      // With a session (confirmation disabled) the auth state takes over.
    }
  };

  if (status === 'email-sent') {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-desk-line bg-white/[0.03] p-6 py-10 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-leaf-500/15 text-leaf-500">
          <CheckCircle2 className="size-6" aria-hidden />
        </span>
        <div className="text-center">
          <h2 className="font-display text-2xl font-medium tracking-tight">Check your inbox</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-desk-400">
            We sent a confirmation link to <strong>{email.trim()}</strong>. Open it to activate your
            account, then come back and sign in.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setStatus('idle')}>
          Back
        </Button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-desk-line bg-white/[0.03] p-6">
      <Button
        type="button"
        variant="secondary"
        size="large"
        className="w-full"
        onClick={handleGoogle}
      >
        <GoogleMark />
        Continue with Google
      </Button>

      <div className="my-6 flex items-center gap-3 text-[11px] uppercase tracking-[0.18em] text-desk-500">
        <span className="h-px flex-1 bg-desk-line" aria-hidden />
        or
        <span className="h-px flex-1 bg-desk-line" aria-hidden />
      </div>

      <div className="mb-5 grid grid-cols-2 rounded-xl bg-ink-950/60 p-1">
        {(['sign-in', 'sign-up'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => switchMode(m)}
            className={cn(
              'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              mode === m ? 'bg-white/[0.07] text-white' : 'text-desk-500 hover:text-desk-300',
            )}
          >
            {m === 'sign-in' ? 'Sign in' : 'Sign up'}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-desk-400">
            Email
          </span>
          <Input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-desk-400">
            Password
          </span>
          <Input
            type="password"
            autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </label>

        {error && (
          <p className="rounded-xl border border-berry-500/30 bg-berry-500/10 px-3 py-2.5 text-sm text-berry-400">
            {error}
          </p>
        )}

        <Button type="submit" size="large" loading={status === 'working'} className="w-full">
          {mode === 'sign-in' ? 'Sign in' : 'Create account'}
        </Button>
      </form>
    </div>
  );
}

function friendlyAuthError(error: { status?: number; message: string }): string {
  if (error.status === 429) {
    return 'Too many attempts from this connection. Wait a few minutes and try again.';
  }
  if (error.message === 'Invalid login credentials') {
    return 'That email and password combination did not match.';
  }
  if (error.message === 'User already registered') {
    return 'An account with that email already exists — try signing in.';
  }
  return error.message;
}

function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props;
  return (
    <input
      {...rest}
      className={cn(
        'h-11 w-full rounded-xl border border-desk-line bg-ink-950 px-3.5 text-sm text-white placeholder:text-desk-500',
        'focus:outline-none focus:ring-2 focus:ring-honey-400/60',
        className,
      )}
    />
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path
        fill="#4285F4"
        d="M17.6 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.1 4.1 0 0 1-1.78 2.7v2.25h2.89c1.69-1.56 2.66-3.85 2.66-6.59Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.46-.8 5.95-2.18l-2.89-2.25c-.8.54-1.83.85-3.06.85-2.35 0-4.35-1.59-5.06-3.72H.95v2.32A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.94 10.7a5.4 5.4 0 0 1 0-3.4V4.98H.95a9 9 0 0 0 0 8.04l2.99-2.32Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.51.45 3.44 1.35L15.1 2.3A9 9 0 0 0 .95 4.98l3 2.32C4.65 5.17 6.65 3.58 9 3.58Z"
      />
    </svg>
  );
}
