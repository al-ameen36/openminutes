import { createFileRoute } from '@tanstack/react-router';

import { config } from '~/server/config';
import { secureEquals } from '~/server/auth';
import {
  chargeFromWebhook,
  flutterwaveSignature,
  verifyTransactionByReference,
} from '~/server/flutterwave';
import { expectedNairaFor, markPaymentFailed, settlePayment, shouldCredit } from '~/server/billing';

/**
 * Flutterwave webhook payload. Accepts every shape the API has shipped:
 * the legacy flat form (`txRef` / `status` at the top level, no `event`),
 * the legacy v3 wrapper (`event` / `data.tx_ref` / `data.status`) and the
 * current wrapper (`type` / `data.reference` / `data.status: "succeeded"`).
 */
type FlutterwaveWebhook = {
  event?: string;
  type?: string;
  id?: number | string;
  txRef?: string;
  tx_ref?: string;
  status?: string;
  currency?: string;
  data?: {
    id?: number | string;
    tx_ref?: string;
    reference?: string;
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

        // The flat shape carries no event name at all; a trusted payload with a
        // reference is enough to treat it as a charge notification, since the
        // API re-verification below is the real gate.
        const { event, txRef, status, currency } = chargeFromWebhook(body);
        const isCharge =
          event === 'charge.completed' ||
          (event == null &&
            (body.txRef != null || body.data?.tx_ref != null || body.data?.reference != null));
        const id = body.data?.id ?? body.id;
        console.log(
          `[billing] webhook: event=${event ?? 'none'} status=${status} ` +
            `txRef=${txRef} id=${id} currency=${currency}`,
        );
        if (isCharge && txRef) {
          if (status === 'successful' || status === 'succeeded') {
            try {
              const tx = await verifyTransactionByReference(txRef);
              const expected = await expectedNairaFor(txRef);
              if (shouldCredit(tx, txRef, expected)) {
                const credited = await settlePayment(txRef);
                console.log(`[billing] settled ${txRef}: +${credited} credits`);
              } else {
                console.log(`[billing] webhook ignored: transaction mismatch for ${txRef}`);
              }
            } catch (err) {
              console.error('[billing] webhook verification failed:', err);
              return new Response(null, { status: 500 });
            }
          } else if (status === 'failed') {
            await markPaymentFailed(txRef);
          } else {
            console.log(`[billing] webhook unhandled status for ${txRef}: ${status ?? 'none'}`);
          }
        } else {
          console.log(
            `[billing] webhook skipped: event=${event ?? 'none'} txRef=${txRef ?? 'none'}`,
          );
        }

        return new Response(null, { status: 200 });
      },
    },
  },
});
