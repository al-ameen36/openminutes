import { createFileRoute } from '@tanstack/react-router';

import { config } from '~/server/config';
import { secureEquals } from '~/server/auth';
import { enforceRateLimit } from '~/server/rateLimit';
import { resolveStalePayments } from '~/server/billing';

/** Oldest a pending/failed checkout must be before the hourly sweep re-checks it. */
const STALE_AFTER_MINUTES = 30;

/** In-process ceiling for sweep invocations (each runs up to 100 Flutterwave
 * verifies), so even a leaked cron secret can't burn provider quota freely. */
const SWEEP_RATE_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000 };

/**
 * Hourly reconciliation sweep (cron → /api/billing/sweep). Re-verifies
 * every pending/failed checkout across all accounts against Flutterwave and
 * settles the ones that actually succeeded, covering webhooks that were lost,
 * late, or misconfigured. Guarded by CRON_SECRET: the scheduler sends it as
 * the Authorization bearer on cron invocations. When billing is enabled the
 * secret is mandatory — the platform cron header alone is trivially spoofable
 * and an unauthenticated sweep is a free Flutterwave API spam path — so a
 * missing secret fails closed with 403.
 */
export const Route = createFileRoute('/api/billing/sweep')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = config.cron.secret;
        if (secret) {
          const provided = request.headers.get('authorization') ?? '';
          if (!secureEquals(`Bearer ${secret}`, provided)) {
            return new Response(null, { status: 401 });
          }
        } else if (config.deployment.billingEnabled) {
          return new Response(null, { status: 403 });
        } else if (request.headers.get('x-vercel-cron') !== '1') {
          return new Response(null, { status: 401 });
        }

        const limited = enforceRateLimit('cron:sweep', SWEEP_RATE_LIMIT);
        if (limited) return limited;

        return Response.json(await resolveStalePayments(STALE_AFTER_MINUTES));
      },
    },
  },
});
