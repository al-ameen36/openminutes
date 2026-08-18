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
  // Read `next` straight from the URL: a validateSearch-based schema makes
  // TanStack "canonicalize" the search on the server (redirecting /sign-in to
  // /sign-in?next=null), which we don't want for an optional query param.
  const location = useLocation();
  const search = location.search as Record<string, unknown>;
  const next = typeof search.next === 'string' ? search.next : null;
  const auth = useAuth();

  // Where Google OAuth should return the browser. Landing back on /sign-in
  // would just flash the login form and forward on; instead the code exchange
  // happens on the home page, which renders straight to the dashboard (and
  // honors `next` for deep links). The share page keeps its own redirect.
  // Computed client-side only: the URL is consumed by a click handler, and
  // `window` doesn't exist during the server render.
  let oauthTarget: URL | null = null;
  if (typeof window !== 'undefined') {
    oauthTarget = new URL(window.location.origin);
    const target = safeLocalNext(next, window.location.origin);
    if (target) oauthTarget.searchParams.set('next', target);
  }

  // Once booted (or a Google redirect exchanges the code), head to the
  // originally requested page — but never bounce back into the sign-in page,
  // which would just reload it forever.
  useEffect(() => {
    if (auth.status === 'signed-in') {
      const target = safeLocalNext(next, window.location.origin) ?? '/';
      window.location.assign(target);
    }
  }, [auth.status, next]);

  if (auth.status === 'loading') {
    return (
      <Shell>
        <p className="text-sm text-desk-400">Checking your session…</p>
      </Shell>
    );
  }

  if (auth.status === 'disabled') {
    return (
      <Shell>
        <p className="max-w-sm text-center text-sm leading-relaxed text-desk-400">
          Account auth isn&apos;t configured on this server, so sign-in is disabled. Set{' '}
          <code className="text-desk-200">SUPABASE_URL</code> and{' '}
          <code className="text-desk-200">SUPABASE_PUBLISHABLE_KEY</code> to enable it.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-full bg-honey-400 px-5 py-2.5 text-sm font-medium text-ink-950 hover:bg-honey-300"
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
          <h1 className="font-display text-3xl font-medium tracking-tight">
            {mode === 'sign-in' ? 'Welcome back' : 'Create your account'}
          </h1>
          <p className="mt-2 text-sm text-desk-400">
            Your recordings and minutes are private to your account.
          </p>
        </div>

        <AuthForm oauthRedirectTo={oauthTarget?.toString()} onModeChange={setMode} />

        <p className="mt-6 text-center text-xs text-desk-500">
          Sign-in is handled by Supabase. Passwords are never sent to this server.
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-desk-900 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 45% at 50% -5%, rgb(233 171 68 / 0.13), transparent 70%), radial-gradient(40% 35% at 85% 100%, rgb(96 105 140 / 0.16), transparent 70%)',
        }}
      />
      <div className="relative mx-auto flex min-h-dvh max-w-2xl flex-col px-6 pb-16 pt-8 sm:px-8">
        <header className="flex items-center justify-between">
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
