import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { queryClient } from '~/client/queryClient';
import { initAuth, setUnauthorizedRedirect, useAuth } from '~/client/auth/session';
import { identifyUser, resetUser } from '~/client/analytics';
import { ToastProvider } from '~/client/components/ui/Toast';
import appCss from '~/styles/app.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'OpenMinutes — Turn meeting recordings into useful minutes' },
      {
        name: 'description',
        content:
          'Upload a meeting recording and get a clean transcript plus structured minutes — decisions, action items and key points.',
      },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    ],
  }),
  component: RootComponent,
  shellComponent: RootDocument,
});

function RootComponent() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthBootstrap />
        <Outlet />
      </ToastProvider>
    </QueryClientProvider>
  );
}

/**
 * Boots the Supabase session once and re-triggers any queries that raced it
 * (a fetch fired while auth was still loading gets a 401 with no token yet).
 */
function AuthBootstrap() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const wasSignedIn = useRef(false);

  useEffect(() => {
    setUnauthorizedRedirect((to) => {
      const next = window.location.pathname + window.location.search;
      window.location.assign(`${to}?${new URLSearchParams({ next })}`);
    });
    void initAuth();
    return () => setUnauthorizedRedirect(null);
  }, []);

  useEffect(() => {
    const signedIn = auth.status === 'signed-in';
    if (signedIn && !wasSignedIn.current) {
      void queryClient.invalidateQueries();
      if (auth.status === 'signed-in') {
        identifyUser(auth.user.id, auth.user.email);
      }
    }
    if (!signedIn && wasSignedIn.current) {
      resetUser();
    }
    wasSignedIn.current = signedIn;
  }, [auth, queryClient]);

  return null;
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
