import { createFileRoute } from '@tanstack/react-router';
import { timingSafeEqual } from 'node:crypto';

import { config } from '~/server/config';
import { digest } from '~/server/auth';
import { verifyTransaction } from '~/server/flutterwave';
import { markPaymentFailed, settlePayment } from '~/server/billing';

type FlutterwaveWebhook = {
  event?: string;
  data?: {
    id?: number;
    tx_ref?: string;
    status?: string;
    currency?: string;
  };
};

/**
 * Flutterwave webhook receiver. Requests are trusted only when the `verif-hash`
 * header matches the secret hash set in the Flutterwave dashboard; successful
 * charges are then re-confirmed against the Flutterwave API before the pending
 * checkout is settled. Settlement is idempotent on tx_ref, so a retried
 * notification can never double-credit. Always answers 200 to stop retries.
 */
export const Route = createFileRoute('/api/webhooks/flutterwave')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const hash = request.headers.get('verif-hash');
        if (
          !config.flutterwave.enabled ||
          !config.flutterwave.webhookSecretHash ||
          !hash ||
          !timingSafeEqual(digest(hash), digest(config.flutterwave.webhookSecretHash))
        ) {
          return new Response(null, { status: 401 });
        }

        let body: FlutterwaveWebhook;
        try {
          body = (await request.json()) as FlutterwaveWebhook;
        } catch {
          return new Response(null, { status: 400 });
        }

        const txRef = body.data?.tx_ref;
        if (body.event === 'charge.completed' && txRef) {
          if (body.data?.status === 'successful') {
            try {
              const tx = await verifyTransaction(body.data.id ?? 0);
              if (
                tx.status === 'successful' &&
                tx.tx_ref === txRef &&
                tx.currency === config.flutterwave.currency
              ) {
                const credited = await settlePayment(txRef);
                if (credited > 0) {
                  console.log(`[billing] settled ${txRef}: +${credited} credits`);
                }
              }
            } catch (err) {
              console.error('[billing] webhook verification failed:', err);
            }
          } else if (body.data?.status === 'failed') {
            await markPaymentFailed(txRef);
          }
        }

        return new Response(null, { status: 200 });
      },
    },
  },
});
