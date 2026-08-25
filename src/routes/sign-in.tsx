import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createFileRoute, Link, useLocation } from '@tanstack/react-router';

import { useAuth } from '~/client/auth/session';
import { safeLocalNext } from '~/client/lib/next';
import { AuthForm, type AuthMode } from '~/client/components/auth/AuthForm';
import { Logo } from '~/client/components/ui/Logo';

export const Route = createFileRoute('/sign-in')({
  component: SignInPage,
});

function SignInPage() {
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const location = useLocation();
  const search = location.search as Record<string, unknown>;
  const next = typeof search.next === 'string' ? search.next : null;
  const auth = useAuth();

  let oauthTarget: URL | null = null;
  if (typeof window !== 'undefined') {
    oauthTarget = new URL(window.location.origin);
    const target = safeLocalNext(next, window.location.origin);
    if (target) oauthTarget.searchParams.set('next', target);
  }

  useEffect(() => {
    if (auth.status === 'signed-in') {
      const target = safeLocalNext(next, window.location.origin) ?? '/';
      window.location.assign(target);
    }
  }, [auth.status, next]);

  if (auth.status === 'loading') {
    return (
      <Shell>
        <p className="text-sm text-slate-400">Checking your session…</p>
      </Shell>
    );
  }

  if (auth.status === 'disabled') {
    return (
      <Shell>
        <p className="max-w-sm text-center text-sm leading-relaxed text-slate-400">
          Account auth isn&apos;t configured on this server, so sign-in is disabled. Set{' '}
          <code className="text-slate-200">SUPABASE_URL</code> and{' '}
          <code className="text-slate-200">SUPABASE_PUBLISHABLE_KEY</code> to enable it.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-2xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-[#090A0F] transition-colors hover:bg-amber-300 active:scale-[0.98]"
        >
          Back to OpenMinutes
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="w-full max-w-[420px]">
        <div className="mb-8 text-center">
          <h1 className="font-manrope text-3xl font-black tracking-tight text-white">
            {mode === 'sign-in' ? 'Welcome back' : 'Create your account'}
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Your recordings and minutes are private to your account.
          </p>
        </div>

        <AuthForm oauthRedirectTo={oauthTarget?.toString()} onModeChange={setMode} />

        <p className="mt-6 text-center text-xs text-slate-500">
          Sign-in is handled by Supabase. Passwords are never sent to this server.
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#090A0F] text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
      />
      <div className="relative z-10 mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-16 pt-8 sm:px-6">
        <header className="flex shrink-0 items-center justify-between">
          <Link to="/">
            <Logo />
          </Link>
        </header>
        <main className="flex flex-1 flex-col items-center justify-center py-14 text-center">
          {children}
        </main>
      </div>
    </div>
  );
}
