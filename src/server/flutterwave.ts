import { createHmac } from 'node:crypto';

import { config } from './config';

const FW_BASE_URL = 'https://api.flutterwave.com/v3';

/** Raised when the Flutterwave API rejects a request or returns an error. */
export class FlutterwaveError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'FlutterwaveError';
    this.status = status;
  }
}

/** Shape of a verified transaction (the fields we care about). */
export type FlutterwaveTransaction = {
  id: number;
  tx_ref: string;
  amount: number;
  currency: string;
  status: string;
};

type Fetcher = typeof fetch;

/** Single JSON exchange with the Flutterwave API; unwraps `data` or throws. */
async function fwRequest<T>(
  path: string,
  init: RequestInit = {},
  fetchFn: Fetcher = fetch,
): Promise<T> {
  const res = await fetchFn(`${FW_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.flutterwave.secretKey}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });

  // Flutterwave always returns JSON; a non-JSON body is an infra failure.
  const body = (await res.json().catch(() => null)) as {
    status?: string;
    message?: string;
    data?: T;
  } | null;

  if (!res.ok || body?.status !== 'success') {
    throw new FlutterwaveError(
      body?.message ?? 'The payment service could not complete the request. Please try again.',
      res.status >= 500 || res.status === 0 ? 502 : res.status,
    );
  }
  return (body?.data as T) ?? (null as T);
}

/** Issues a standard payment link charged in Naira. */
export async function createPayment(
  input: {
    amountNgn: number;
    txRef: string;
    redirectUrl: string;
    email: string;
    name?: string | null;
  },
  fetchFn: Fetcher = fetch,
): Promise<{ link: string }> {
  const { link } = await fwRequest<{ link: string }>(
    '/payments',
    {
      method: 'POST',
      headers: { 'X-Idempotency-Key': input.txRef },
      body: JSON.stringify({
        tx_ref: input.txRef,
        amount: String(input.amountNgn),
        currency: 'NGN',
        redirect_url: input.redirectUrl,
        customer: {
          email: input.email,
          ...(input.name ? { name: input.name } : {}),
        },
        customizations: {
          title: 'OpenMinutes credits',
        },
      }),
    },
    fetchFn,
  );
  if (!link) throw new FlutterwaveError('Flutterwave returned no payment link.');
  return { link };
}

/** Re-queries a transaction to confirm its real state before crediting. */
export async function verifyTransaction(
  transactionId: number | string,
  fetchFn: Fetcher = fetch,
): Promise<FlutterwaveTransaction> {
  return fwRequest<FlutterwaveTransaction>(
    `/transactions/${encodeURIComponent(String(transactionId))}/verify`,
    {},
    fetchFn,
  );
}

/** Re-queries a transaction by its checkout reference (no transaction id). */
export async function verifyTransactionByReference(
  txRef: string,
  fetchFn: Fetcher = fetch,
): Promise<FlutterwaveTransaction> {
  return fwRequest<FlutterwaveTransaction>(
    `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
    {},
    fetchFn,
  );
}

/** HMAC-SHA256 hex signature Flutterwave signs webhook bodies with. */
export function flutterwaveSignature(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

/**
 * The fields of a payment-charge webhook, normalized across the three payload
 * shapes Flutterwave has shipped: the legacy flat form (`txRef` / `status` at
 * the top level, no event name), the legacy v3 wrapper (`event` +
 * `data.tx_ref` / `data.status`) and the current wrapper (`type` +
 * `data.reference` / `data.status: "succeeded"`).
 */
export function chargeFromWebhook(payload: {
  id?: number | string;
  event?: string;
  type?: string;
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
}): { event: string | null; txRef: string | null; status: string | null; currency: string | null } {
  const nested = payload.data;
  const event = payload.type ?? payload.event ?? null;
  const txRef = nested?.reference ?? nested?.tx_ref ?? payload.txRef ?? payload.tx_ref ?? null;
  const status = nested?.status ?? payload.status ?? null;
  const currency = nested?.currency ?? payload.currency ?? null;
  return { event, txRef, status, currency };
}

/**
 * Plausibility floor for a USD->NGN rate. Flutterwave's sandbox returns a
 * ~1:1 stub (0.985) and the pre-April-2026 API returned source-per-destination
 * (~0.0007); the real rate has stayed well above 100 NGN/USD for years, so
 * anything below the floor is an artifact, not a usable rate.
 */
export const MIN_PLAUSIBLE_NGN_PER_USD = 100;

/** Whether a USD->NGN rate could be real (see `MIN_PLAUSIBLE_NGN_PER_USD`). */
export function plausibleUsdToNgnRate(rate: number): boolean {
  return Number.isFinite(rate) && rate >= MIN_PLAUSIBLE_NGN_PER_USD;
}

/** Current Flutterwave USD->NGN transfer rate (NGN needed per 1 USD). */
export async function fetchUsdToNgnRate(fetchFn: Fetcher = fetch): Promise<number> {
  const data = await fwRequest<{ rate: number }>(
    '/transfers/rates?amount=1&source_currency=USD&destination_currency=NGN',
    {},
    fetchFn,
  );
  const rate = Number(data?.rate);
  if (!plausibleUsdToNgnRate(rate)) {
    throw new FlutterwaveError('Flutterwave returned an invalid USD->NGN rate.');
  }
  return rate;
}

/**
 * Public USD->NGN reference rate from open.er-api.com, used as a fallback when
 * Flutterwave's sandbox returns its implausible ~1:1 stub (test-mode keys).
 * Shares the same plausibility floor so an artifact can never leak through.
 */
export async function fetchPublicUsdToNgnRate(fetchFn: Fetcher = fetch): Promise<number> {
  const res = await fetchFn('https://open.er-api.com/v6/latest/USD');
  const body = (await res.json().catch(() => null)) as { rates?: Record<string, unknown> } | null;
  if (!res.ok || !body?.rates) {
    throw new Error('The public FX service could not provide a USD->NGN rate.');
  }
  const rate = Number(body.rates.NGN);
  if (!plausibleUsdToNgnRate(rate)) {
    throw new Error('The public FX service returned an invalid USD->NGN rate.');
  }
  return rate;
}
