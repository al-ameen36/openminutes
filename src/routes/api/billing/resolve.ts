import { createFileRoute } from '@tanstack/react-router';

import { authorize } from '~/server/auth';
import { config } from '~/server/config';
import { resolvePendingPayments } from '~/server/billing';

/**
 * Backup reconciliation for the signed-in account: re-checks its pending and
 * failed checkouts against Flutterwave and settles any that actually went
 * through. The client calls this once right after a successful payment
 * redirect, so a late or lost webhook can't leave the balance uncredited.
 */
export const Route = createFileRoute('/api/billing/resolve')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authorize(request, config.rateLimit.billing);
        if (auth instanceof Response) return auth;

        return Response.json(await resolvePendingPayments(auth.id ?? ''));
      },
    },
  },
});
