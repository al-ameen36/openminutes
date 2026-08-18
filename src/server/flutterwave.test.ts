import { afterEach, describe, expect, it, vi } from 'vitest';

import { config } from './config';
import {
  chargeFromWebhook,
  createPayment,
  fetchPublicUsdToNgnRate,
  FlutterwaveError,
  fetchUsdToNgnRate,
  flutterwaveSignature,
  verifyTransaction,
  verifyTransactionByReference,
} from './flutterwave';

const ORIGINAL_SECRET = config.flutterwave.secretKey;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  config.flutterwave.secretKey = ORIGINAL_SECRET;
  vi.unstubAllGlobals();
});

const PAYMENT_INPUT = {
  amountNgn: 1500,
  txRef: 'om-1',
  redirectUrl: 'https://app.test/billing',
  email: 'ada@example.test',
};

describe('createPayment', () => {
  it('posts to /payments with the secret and a NGN amount', async () => {
    const fetchMock = vi.fn(
      async (input: unknown, init?: { method?: string; headers?: object; body?: string }) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(url).toBe('https://api.flutterwave.com/v3/payments');
        expect(init?.method).toBe('POST');
        expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-key' });
        expect(body).toMatchObject({
          tx_ref: 'om-1',
          amount: '1500',
          currency: 'NGN',
          redirect_url: 'https://app.test/billing',
        });
        expect(body.customer).toMatchObject({ email: 'ada@example.test' });
        return jsonResponse({
          status: 'success',
          data: { link: 'https://checkout.flutterwave.com/pay/xyz' },
        });
      },
    );
    config.flutterwave.secretKey = 'test-key';
    vi.stubGlobal('fetch', fetchMock);

    const { link } = await createPayment(PAYMENT_INPUT);
    expect(link).toBe('https://checkout.flutterwave.com/pay/xyz');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('throws a FlutterwaveError when the provider rejects the request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'error', message: 'Invalid key' }, 401)),
    );
    await expect(createPayment(PAYMENT_INPUT)).rejects.toThrow(FlutterwaveError);
    await expect(createPayment(PAYMENT_INPUT)).rejects.toThrow(/Invalid key/);
  });

  it('throws when the response carries no payment link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'success', data: {} })),
    );
    await expect(createPayment(PAYMENT_INPUT)).rejects.toThrow(/no payment link/i);
  });
});

describe('verifyTransaction', () => {
  it('parses the verified transaction', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          status: 'success',
          data: { id: 42, tx_ref: 'om-1', amount: 1500, currency: 'NGN', status: 'successful' },
        }),
      ),
    );
    const tx = await verifyTransaction(42);
    expect(tx).toMatchObject({ id: 42, tx_ref: 'om-1', status: 'successful', currency: 'NGN' });
  });
});

describe('verifyTransactionByReference', () => {
  it('queries verify_by_reference with the tx_ref', async () => {
    const fetchMock = vi.fn(async (input: unknown) => {
      expect(String(input)).toBe(
        'https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=om-1',
      );
      return jsonResponse({
        status: 'success',
        data: { id: 42, tx_ref: 'om-1', amount: 1500, currency: 'NGN', status: 'successful' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const tx = await verifyTransactionByReference('om-1');
    expect(tx).toMatchObject({ tx_ref: 'om-1', status: 'successful' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('URL-encodes the reference', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          status: 'success',
          data: { id: 1, tx_ref: 'om-1', amount: 1, currency: 'NGN', status: 'successful' },
        }),
      ),
    );
    await verifyTransactionByReference('om a b');
    expect(String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toBe(
      'https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=om%20a%20b',
    );
  });
});

describe('flutterwaveSignature', () => {
  it('is the HMAC-SHA256 hex of the body', () => {
    expect(flutterwaveSignature('{"event":"charge.completed"}', 'shh')).toBe(
      'd9da9cf4e9182dc0b2d017d415fa088daac8ede30e91daec168a965a79b95a56',
    );
  });

  it('differs when the body or secret changes', () => {
    const base = flutterwaveSignature('{"a":1}', 'secret');
    expect(flutterwaveSignature('{"a":2}', 'secret')).not.toBe(base);
    expect(flutterwaveSignature('{"a":1}', 'other')).not.toBe(base);
  });
});

describe('chargeFromWebhook', () => {
  it('reads the flat shape (no event name)', () => {
    expect(
      chargeFromWebhook({
        id: 10435216,
        txRef: 'om-1',
        status: 'successful',
        currency: 'NGN',
      }),
    ).toEqual({ event: null, txRef: 'om-1', status: 'successful', currency: 'NGN' });
  });

  it('reads the legacy v3 wrapper', () => {
    expect(
      chargeFromWebhook({
        event: 'charge.completed',
        data: { tx_ref: 'om-2', status: 'successful', currency: 'NGN' },
      }),
    ).toEqual({ event: 'charge.completed', txRef: 'om-2', status: 'successful', currency: 'NGN' });
  });

  it('reads the current wrapper', () => {
    expect(
      chargeFromWebhook({
        type: 'charge.completed',
        data: { reference: 'om-3', status: 'succeeded', currency: 'NGN' },
      }),
    ).toEqual({ event: 'charge.completed', txRef: 'om-3', status: 'succeeded', currency: 'NGN' });
  });
});

describe('fetchUsdToNgnRate', () => {
  it('parses the rate from the transfer-rates endpoint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'success', data: { rate: 1372 } })),
    );
    await expect(fetchUsdToNgnRate()).resolves.toBe(1372);
  });

  it('rejects a non-positive rate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'success', data: { rate: 0 } })),
    );
    await expect(fetchUsdToNgnRate()).rejects.toThrow(FlutterwaveError);
  });

  it('rejects the sandbox ~1:1 stub rate as implausible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'success', data: { rate: 0.985 } })),
    );
    await expect(fetchUsdToNgnRate()).rejects.toThrow(FlutterwaveError);
  });

  it('rejects a pre-convention-flip (source-per-destination) rate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'success', data: { rate: 0.0007 } })),
    );
    await expect(fetchUsdToNgnRate()).rejects.toThrow(FlutterwaveError);
  });
});

describe('fetchPublicUsdToNgnRate', () => {
  it('parses the NGN rate from open.er-api.com', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ result: 'success', rates: { NGN: 1360.58 } })),
    );
    await expect(fetchPublicUsdToNgnRate()).resolves.toBe(1360.58);
  });

  it('rejects an implausible NGN rate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ result: 'success', rates: { NGN: 0.985 } })),
    );
    await expect(fetchPublicUsdToNgnRate()).rejects.toThrow(/invalid USD->NGN rate/);
  });

  it('throws when the provider fails or omits rates', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'upstream' }, 500)),
    );
    await expect(fetchPublicUsdToNgnRate()).rejects.toThrow(/could not provide/);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ result: 'success', rates: {} })),
    );
    await expect(fetchPublicUsdToNgnRate()).rejects.toThrow(/invalid USD->NGN rate/);
  });
});
