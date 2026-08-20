import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const secureEquals = vi.hoisted(() => vi.fn((a: string, b: string) => a === b));

const chargeFromWebhook = vi.hoisted(() => vi.fn());
const flutterwaveSignature = vi.hoisted(() => vi.fn());
const verifyTransactionByReference = vi.hoisted(() => vi.fn());

const expectedNairaFor = vi.hoisted(() => vi.fn());
const markPaymentFailed = vi.hoisted(() => vi.fn());
const settlePayment = vi.hoisted(() => vi.fn());
const shouldCredit = vi.hoisted(() => vi.fn());

const config = vi.hoisted(() => ({
  flutterwave: {
    enabled: true,
    webhookSecretHash: 'shh',
  },
}));

vi.mock('~/server/auth', () => ({ secureEquals }));
vi.mock('~/server/flutterwave', () => ({
  chargeFromWebhook,
  flutterwaveSignature,
  verifyTransactionByReference,
}));
vi.mock('~/server/billing', () => ({
  expectedNairaFor,
  markPaymentFailed,
  settlePayment,
  shouldCredit,
}));
vi.mock('~/server/config', () => ({ config }));

import { Route } from './flutterwave';

function webhookRequest(body: unknown, headers: Record<string, string> = {}): Request {
  const raw = JSON.stringify(body);
  return new Request('http://openminutes.test/api/webhooks/flutterwave', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: raw,
  });
}

function signedRequest(body: unknown): Request {
  const raw = JSON.stringify(body);
  flutterwaveSignature.mockReturnValue(sha256(raw));
  return webhookRequest(body, { 'flutterwave-signature': sha256(raw) });
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

beforeEach(() => {
  vi.clearAllMocks();
  flutterwaveSignature.mockImplementation(() => '');
  config.flutterwave.enabled = true;
  config.flutterwave.webhookSecretHash = 'shh';
  // By default treat every webhook as a valid charge that settles cleanly.
  chargeFromWebhook.mockImplementation(() => ({
    event: 'charge.completed',
    txRef: 'om-1',
    status: 'successful',
    currency: 'NGN',
  }));
  verifyTransactionByReference.mockResolvedValue({
    id: 1,
    tx_ref: 'om-1',
    status: 'successful',
    currency: 'NGN',
    amount: 1500,
  });
  expectedNairaFor.mockResolvedValue(1500);
  shouldCredit.mockReturnValue(true);
  settlePayment.mockResolvedValue('150');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

type HandlerCtx = { params?: Record<string, string>; request: Request };

type RouteLike = { options: { server?: { handlers?: unknown } } };

function routeHandlers(route: RouteLike): Record<string, (input: HandlerCtx) => Promise<Response>> {
  return (route.options.server?.handlers ?? {}) as Record<
    string,
    (input: HandlerCtx) => Promise<Response>
  >;
}

describe('POST /api/webhooks/flutterwave', () => {
  it('settles a signature-authenticated successful charge', async () => {
    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 1 }) });

    expect(res.status).toBe(200);
    expect(verifyTransactionByReference).toHaveBeenCalledWith('om-1');
    expect(settlePayment).toHaveBeenCalledWith('om-1');
  });

  it('settles a charge authenticated by the legacy verif-hash header', async () => {
    const res = await routeHandlers(Route).POST({
      request: webhookRequest({ id: 1 }, { 'verif-hash': 'shh' }),
    });

    expect(res.status).toBe(200);
    expect(settlePayment).toHaveBeenCalledWith('om-1');
  });

  it('rejects a request with no signature or verif-hash', async () => {
    const res = await routeHandlers(Route).POST({ request: webhookRequest({ id: 1 }) });

    expect(res.status).toBe(401);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('rejects a request with a bad signature', async () => {
    const res = await routeHandlers(Route).POST({
      request: webhookRequest({ id: 1 }, { 'flutterwave-signature': 'deadbeef' }),
    });

    expect(res.status).toBe(401);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('rejects a request with a mismatched verif-hash', async () => {
    const res = await routeHandlers(Route).POST({
      request: webhookRequest({ id: 1 }, { 'verif-hash': 'wrong' }),
    });

    expect(res.status).toBe(401);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('rejects with 401 when payments are disabled', async () => {
    config.flutterwave.enabled = false;

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 1 }) });

    expect(res.status).toBe(401);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('rejects with 401 when no webhook secret is configured', async () => {
    config.flutterwave.webhookSecretHash = '';

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 1 }) });

    expect(res.status).toBe(401);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('rejects a non-JSON body with 400', async () => {
    const raw = 'not-json';
    flutterwaveSignature.mockReturnValue(sha256(raw));
    const request = new Request('http://openminutes.test/api/webhooks/flutterwave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'flutterwave-signature': sha256(raw) },
      body: raw,
    });
    const res = await routeHandlers(Route).POST({ request });

    expect(res.status).toBe(400);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('does not settle a charge whose re-verification disagrees with the expected amount', async () => {
    shouldCredit.mockReturnValue(false);

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 1 }) });

    expect(res.status).toBe(200);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('marks a failed charge as failed', async () => {
    chargeFromWebhook.mockReturnValue({
      event: 'charge.completed',
      txRef: 'om-2',
      status: 'failed',
      currency: 'NGN',
    });

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 2 }) });

    expect(res.status).toBe(200);
    expect(markPaymentFailed).toHaveBeenCalledWith('om-2');
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('returns 500 so Flutterwave retries when re-verification fails', async () => {
    verifyTransactionByReference.mockRejectedValue(new Error('provider down'));

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 1 }) });

    expect(res.status).toBe(500);
    expect(settlePayment).not.toHaveBeenCalled();
  });

  it('ignores a non-charge event', async () => {
    chargeFromWebhook.mockReturnValue({
      event: 'transfer.completed',
      txRef: 'om-3',
      status: 'successful',
      currency: 'NGN',
    });

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 3 }) });

    expect(res.status).toBe(200);
    expect(settlePayment).not.toHaveBeenCalled();
    expect(markPaymentFailed).not.toHaveBeenCalled();
  });

  it('ignores a flat-shape payload with no reference', async () => {
    chargeFromWebhook.mockReturnValue({ event: null, txRef: null, status: null, currency: null });

    const res = await routeHandlers(Route).POST({ request: signedRequest({ id: 4 }) });

    expect(res.status).toBe(200);
    expect(settlePayment).not.toHaveBeenCalled();
  });
});
