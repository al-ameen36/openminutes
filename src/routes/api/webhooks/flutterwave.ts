import { createFileRoute } from '@tanstack/react-router';

import { config } from '~/server/config';
import { secureEquals } from '~/server/auth';
import { flutterwaveSignature, verifyTransaction } from '~/server/flutterwave';
import { expectedNairaFor, markPaymentFailed, settlePayment, shouldCredit } from '~/server/billing';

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
 * Flutterwave webhook receiver. Requests are trusted only when they carry a
 * valid signature: the newer `flutterwave-signature` HMAC-SHA256 header over
 * the raw body (preferred when present), or the legacy `verif-hash` header
 * matching the dashboard secret hash. Successful charges are then re-confirmed
 * against the Flutterwave API — status, reference, currency and amount — before
 * the pending checkout is settled.
 *
 * Settlement is idempotent on tx_ref, so a retried notification can never
 * double-credit. Acknowledged events answer 200 to stop retries; failures to
 * re-confirm a successful charge answer 500 so Flutterwave retries (docs:
 * retries are attempted at 30-minute intervals, at most 3 times).
 */
export const Route = createFileRoute('/api/webhooks/flutterwave')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!config.flutterwave.enabled || !config.flutterwave.webhookSecretHash) {
          return new Response(null, { status: 401 });
        }

        const raw = await request.text();
        const signature = request.headers.get('flutterwave-signature');
        const verifHash = request.headers.get('verif-hash');
        let trusted = false;
        if (signature) {
          trusted = secureEquals(
            flutterwaveSignature(raw, config.flutterwave.webhookSecretHash),
            signature,
          );
        } else if (verifHash) {
          trusted = secureEquals(verifHash, config.flutterwave.webhookSecretHash);
        }
        if (!trusted) {
          return new Response(null, { status: 401 });
        }

        let body: FlutterwaveWebhook;
        try {
          body = JSON.parse(raw) as FlutterwaveWebhook;
        } catch {
          return new Response(null, { status: 400 });
        }

        const txRef = body.data?.tx_ref;
        if (body.event === 'charge.completed' && txRef) {
          if (body.data?.status === 'successful') {
            try {
              const tx = await verifyTransaction(body.data.id ?? 0);
              const expected = await expectedNairaFor(txRef);
              if (shouldCredit(tx, txRef, expected)) {
                const credited = await settlePayment(txRef);
                if (credited > 0) {
                  console.log(`[billing] settled ${txRef}: +${credited} credits`);
                }
              } else {
                console.log(`[billing] webhook ignored: transaction mismatch for ${txRef}`);
              }
            } catch (err) {
              console.error('[billing] webhook verification failed:', err);
              return new Response(null, { status: 500 });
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
