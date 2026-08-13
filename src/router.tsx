import { createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center bg-desk-900 px-6 text-center text-white">
      <div>
        <p className="font-display text-5xl font-medium text-honey-300">404</p>
        <p className="mt-3 text-sm text-desk-400">
          This page doesn't exist. It may have expired or moved.
        </p>
        <a
          href="/"
          className="mt-6 inline-flex rounded-full bg-honey-400 px-5 py-2.5 text-sm font-medium text-ink-950 hover:bg-honey-300"
        >
          Back to OpenMinutes
        </a>
      </div>
    </div>
  );
}

export function getRouter() {
  const router = createRouter({
    routeTree,
    defaultPreload: 'intent',
    scrollRestoration: true,
    defaultNotFoundComponent: NotFound,
  });
  return router;
}
