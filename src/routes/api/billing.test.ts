import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authorize = vi.hoisted(() => vi.fn());
const authenticate = vi.hoisted(() => vi.fn());

const createPayment = vi.hoisted(() => vi.fn());
const FlutterwaveError = vi.hoisted(() => class FlutterwaveError extends Error {});

const createPendingPayment = vi.hoisted(() => vi.fn());
const getFxRate = vi.hoisted(() => vi.fn());
const markPaymentFailed = vi.hoisted(() => vi.fn());
const minutesForUsd = vi.hoisted(() => vi.fn());
const nairaAmountFor = vi.hoisted(() => vi.fn());
const resolvePendingPayments = vi.hoisted(() => vi.fn());
const getBilling = vi.hoisted(() => vi.fn());

const config = vi.hoisted(() => ({
  flutterwave: {
    enabled: true,
    creditsPerUsd: 30,
    bundlesUsd: [
      { usd: 2, minutes: 60 },
      { usd: 4, minutes: 120 },
    ],
    minPurchaseUsd: 2,
  },
  rateLimit: { billing: { limit: 10, windowMs: 60000 } },
  app: { baseUrl: '' },
  deployment: { billingEnabled: true },
}));

vi.mock('~/server/auth', () => ({ authorize, authenticate }));
vi.mock('~/server/flutterwave', () => ({ createPayment, FlutterwaveError }));
vi.mock('~/server/billing', () => ({
  createPendingPayment,
  getFxRate,
  markPaymentFailed,
  minutesForUsd,
  nairaAmountFor,
  resolvePendingPayments,
  getBilling,
}));
vi.mock('~/server/config', () => ({ config }));

import { Route as CheckoutRoute } from './billing/checkout';
import { Route as ResolveRoute } from './billing/resolve';
import { Route as BillingRoute } from './billing';

const USER = { id: 'user-1', email: 'ada@example.test', token: null };

type HandlerCtx = { params?: Record<string, string>; request: Request };

type RouteLike = { options: { server?: { handlers?: unknown } } };

function routeHandlers(route: RouteLike): Record<string, (input: HandlerCtx) => Promise<Response>> {
  return (route.options.server?.handlers ?? {}) as Record<
    string,
    (input: HandlerCtx) => Promise<Response>
  >;
}

function jsonRequest(body: unknown): Request {
  return new Request('http://openminutes.test/api/billing/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  authorize.mockResolvedValue(USER);
  config.flutterwave.enabled = true;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/billing', () => {
  it('returns the billing snapshot for the signed-in account', async () => {
    authenticate.mockResolvedValue(USER);
    getBilling.mockResolvedValue({ enabled: true, balanceMinutes: 60, bundlesUsd: [] });

    const res = await routeHandlers(BillingRoute).GET({
      request: new Request('http://openminutes.test/api/billing'),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: true, balanceMinutes: 60, bundlesUsd: [] });
    expect(getBilling).toHaveBeenCalledWith('user-1', { refreshFx: false });
  });

  it('passes refreshFx=1 through to the snapshot fetch', async () => {
    authenticate.mockResolvedValue(USER);
    getBilling.mockResolvedValue({ enabled: true, balanceMinutes: 0, bundlesUsd: [] });

    await routeHandlers(BillingRoute).GET({
      request: new Request('http://openminutes.test/api/billing?refreshFx=1'),
    });

    expect(getBilling).toHaveBeenCalledWith('user-1', { refreshFx: true });
  });

  it('short-circuits with the auth response when unauthenticated', async () => {
    authenticate.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'auth_required' } }), { status: 401 }),
    );

    const res = await routeHandlers(BillingRoute).GET({
      request: new Request('http://openminutes.test/api/billing'),
    });

    expect(res.status).toBe(401);
    expect(getBilling).not.toHaveBeenCalled();
  });
});

describe('POST /api/billing/checkout', () => {
  it('issues a payment link for a valid bundle', async () => {
    getFxRate.mockResolvedValue(1400);
    minutesForUsd.mockReturnValue(60);
    nairaAmountFor.mockReturnValue(2900);
    createPendingPayment.mockResolvedValue(true);
    createPayment.mockResolvedValue({ link: 'https://checkout.flutterwave.com/pay/x' });

    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2 }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.link).toBe('https://checkout.flutterwave.com/pay/x');
    expect(body.usdAmount).toBe(2);
    expect(body.minutes).toBe(60);
    expect(body.nairaAmount).toBe(2900);
    expect(body.txRef).toMatch(/^om-/);
    expect(createPendingPayment).toHaveBeenCalledWith('user-1', body.txRef, 2, 60, 2900);
  });

  it('rejects a custom top-up below the minimum', async () => {
    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ usdAmount: 1 }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_amount');
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('rejects a custom top-up above the ceiling', async () => {
    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ usdAmount: 501 }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_amount');
  });

  it('rejects an unknown bundle', async () => {
    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 99 }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_bundle');
  });

  it('rejects when both bundle and custom amount are sent', async () => {
    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2, usdAmount: 5 }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_amount');
  });

  it('rejects an unreadable body', async () => {
    const res = await routeHandlers(CheckoutRoute).POST({
      request: new Request('http://openminutes.test/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not-json',
      }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_body');
  });

  it('returns 503 billing_unavailable when payments are disabled', async () => {
    config.flutterwave.enabled = false;

    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2 }),
    });

    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('billing_unavailable');
  });

  it('returns 400 email_required when the account has no email', async () => {
    authorize.mockResolvedValue({ id: 'user-1', email: null, token: null });

    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2 }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('email_required');
  });

  it('returns 503 fx_unavailable when the FX rate cannot be fetched', async () => {
    getFxRate.mockResolvedValue(null);

    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2 }),
    });

    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('fx_unavailable');
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('returns 409 when the pending payment reference already exists', async () => {
    getFxRate.mockResolvedValue(1400);
    minutesForUsd.mockReturnValue(60);
    nairaAmountFor.mockReturnValue(2900);
    createPendingPayment.mockResolvedValue(false);

    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2 }),
    });

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('duplicate_reference');
  });

  it('marks the payment failed and returns 502 when Flutterwave rejects the checkout', async () => {
    getFxRate.mockResolvedValue(1400);
    minutesForUsd.mockReturnValue(60);
    nairaAmountFor.mockReturnValue(2900);
    createPendingPayment.mockResolvedValue(true);
    createPayment.mockRejectedValue(new FlutterwaveError('Invalid key'));

    const res = await routeHandlers(CheckoutRoute).POST({
      request: jsonRequest({ bundleUsd: 2 }),
    });

    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe('payment_provider');
    expect(markPaymentFailed).toHaveBeenCalledWith(expect.stringMatching(/^om-/));
  });
});

describe('POST /api/billing/resolve', () => {
  it('resolves pending payments for the signed-in account', async () => {
    resolvePendingPayments.mockResolvedValue({ settled: 150 });

    const res = await routeHandlers(ResolveRoute).POST({
      request: new Request('http://openminutes.test/api/billing/resolve', { method: 'POST' }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ settled: 150 });
    expect(resolvePendingPayments).toHaveBeenCalledWith('user-1');
  });

  it('short-circuits when authorization fails', async () => {
    authorize.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'auth_required' } }), { status: 401 }),
    );

    const res = await routeHandlers(ResolveRoute).POST({
      request: new Request('http://openminutes.test/api/billing/resolve', { method: 'POST' }),
    });

    expect(res.status).toBe(401);
    expect(resolvePendingPayments).not.toHaveBeenCalled();
  });
});
