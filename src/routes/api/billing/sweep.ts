import { createFileRoute } from '@tanstack/react-router';

import { config } from '~/server/config';
import { secureEquals } from '~/server/auth';
import { resolveStalePayments } from '~/server/billing';

/** Oldest a pending/failed checkout must be before the hourly sweep re-checks it. */
const STALE_AFTER_MINUTES = 30;

/**
 * Hourly reconciliation sweep (Vercel cron → /api/billing/sweep). Re-verifies
 * every pending/failed checkout across all accounts against Flutterwave and
 * settles the ones that actually succeeded, covering webhooks that were lost,
 * late, or misconfigured. Guarded by CRON_SECRET: Vercel sends it as the
 * Authorization bearer on cron invocations.
 */
export const Route = createFileRoute('/api/billing/sweep')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = config.cron.secret;
        const provided = request.headers.get('authorization') ?? '';
        const isCron = request.headers.get('x-vercel-cron') === '1';
        if (!secret || (!isCron && !secureEquals(`Bearer ${secret}`, provided))) {
          return new Response(null, { status: 401 });
        }

        return Response.json(await resolveStalePayments(STALE_AFTER_MINUTES));
      },
    },
  },
});
