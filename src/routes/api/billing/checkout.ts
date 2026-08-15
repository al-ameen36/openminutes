import { createFileRoute } from '@tanstack/react-router';
import { randomUUID } from 'node:crypto';

import { authorize } from '~/server/auth';
import { config } from '~/server/config';
import { apiError, readJson } from '~/server/http';
import { createPayment, FlutterwaveError } from '~/server/flutterwave';
import {
  createPendingPayment,
  getFxRate,
  markPaymentFailed,
  minutesForUsd,
  nairaAmountFor,
} from '~/server/billing';

/** Upper bound for a custom top-up, in USD (prevents absurd checkouts). */
const MAX_CUSTOM_USD = 500;

/**
 * Starts a Flutterwave checkout for prepaid credits. Prices are in USD but the
 * charge is issued in Naira using the daily cached FX rate plus a margin, so
 * Nigerian customers pay in their own currency. A pending payment row records
 * how many minutes the webhook should credit, so FX movement between checkout
 * and settlement never changes what the customer bought.
 */
export const Route = createFileRoute('/api/billing/checkout')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authorize(request, config.rateLimit.billing);
        if (auth instanceof Response) return auth;

        if (!config.flutterwave.enabled) {
          return apiError(503, 'billing_unavailable', 'Payments are not enabled on this server.');
        }
        if (!auth.id || !auth.email) {
          return apiError(400, 'email_required', 'An account email is required to pay.');
        }

        const body = await readJson<{ bundleUsd?: number; usdAmount?: number }>(request);
        if (!body) return apiError(400, 'invalid_body', 'Could not read the request body.');

        const bundleUsd = body.bundleUsd;
        const customUsd = body.usdAmount;
        const hasBundle = Number.isFinite(bundleUsd) && Number(bundleUsd) > 0;
        const hasCustom = Number.isFinite(customUsd) && Number(customUsd) > 0;
        if (hasBundle === hasCustom) {
          return apiError(400, 'invalid_amount', 'Send exactly one of bundleUsd or usdAmount.');
        }

        let usdAmount: number;
        if (hasBundle) {
          const bundle = config.flutterwave.bundlesUsd.find(
            (entry) => entry.usd === Number(bundleUsd),
          );
          if (!bundle) {
            return apiError(400, 'invalid_bundle', 'That bundle is not available.');
          }
          usdAmount = bundle.usd;
        } else {
          usdAmount = Number(customUsd);
          if (usdAmount < config.flutterwave.minPurchaseUsd || usdAmount > MAX_CUSTOM_USD) {
            return apiError(
              400,
              'invalid_amount',
              `Custom top-ups are between $${config.flutterwave.minPurchaseUsd} and $${MAX_CUSTOM_USD}.`,
            );
          }
        }

        const fxRate = await getFxRate();
        if (fxRate === null) {
          return apiError(
            503,
            'fx_unavailable',
            'The Naira exchange rate is not available right now. Try again shortly.',
          );
        }

        const minutes = minutesForUsd(usdAmount, config.flutterwave.creditsPerUsd);
        const nairaAmount = nairaAmountFor(usdAmount, fxRate);
        const txRef = `om-${randomUUID()}`;

        const recorded = await createPendingPayment(
          auth.id,
          txRef,
          usdAmount,
          minutes,
          nairaAmount,
        );
        if (!recorded) {
          return apiError(
            409,
            'duplicate_reference',
            'A checkout for this reference already exists.',
          );
        }

        try {
          const { link } = await createPayment({
            amountNgn: nairaAmount,
            txRef,
            redirectUrl: `${config.app.baseUrl || new URL(request.url).origin}/billing`,
            email: auth.email,
          });
          return Response.json({
            link,
            txRef,
            usdAmount,
            minutes,
            nairaAmount,
            fxRate,
          });
        } catch (err) {
          if (err instanceof FlutterwaveError) {
            // The payment link was never issued, so this checkout can't be
            // settled; mark it failed instead of leaving an orphan pending row.
            await markPaymentFailed(txRef);
            return apiError(502, 'payment_provider', err.message);
          }
          throw err;
        }
      },
    },
  },
});
