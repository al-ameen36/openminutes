import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const ownerAccessToken = vi.hoisted(() => vi.fn());

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc,
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => from(table),
          in: () => from(table),
        }),
      }),
    }),
  }),
}));

vi.mock('./supabaseStore', () => ({
  ownerAccessToken: (ownerId: string | null) => ownerAccessToken(ownerId),
}));

const verifyTransactionByReference = vi.hoisted(() => vi.fn());
vi.mock('./flutterwave', () => ({
  verifyTransactionByReference,
  plausibleUsdToNgnRate: (rate: number) => rate > 100 && rate < 10000,
  fetchUsdToNgnRate: vi.fn(),
  fetchPublicUsdToNgnRate: vi.fn(),
}));

import { config } from './config';
import {
  assertCredits,
  effectiveRate,
  fxStale,
  getBilling,
  getBalance,
  getFxRate,
  minutesForUsd,
  nairaAmountFor,
  shouldCredit,
  debitUsage,
  chargeAiRun,
  refundAiRun,
  createPendingPayment,
  settlePayment,
  resolvePendingPayments,
  resolveStalePayments,
} from './billing';

const ORIGINAL_BILLING_ENABLED = config.deployment.billingEnabled;
const ORIGINAL_FREE_TRIAL = config.deployment.freeTrialMinutes;
const ORIGINAL_FX_OVERRIDE = config.flutterwave.fxOverrideNgn;
const ORIGINAL_FX_MARGIN = config.flutterwave.fxMarginNgn;
const ORIGINAL_FW_ENABLED = config.flutterwave.enabled;

afterEach(() => {
  config.deployment.billingEnabled = ORIGINAL_BILLING_ENABLED;
  config.deployment.freeTrialMinutes = ORIGINAL_FREE_TRIAL;
  config.flutterwave.fxOverrideNgn = ORIGINAL_FX_OVERRIDE;
  config.flutterwave.fxMarginNgn = ORIGINAL_FX_MARGIN;
  config.flutterwave.enabled = ORIGINAL_FW_ENABLED;
  rpc.mockReset();
  from.mockReset();
  ownerAccessToken.mockReset();
  verifyTransactionByReference.mockReset();
});

describe('effectiveRate', () => {
  it('adds the margin to the raw Flutterwave rate', () => {
    expect(effectiveRate(1400, 50)).toBe(1450);
    expect(effectiveRate(1200, 0)).toBe(1200);
  });
});

describe('nairaAmountFor', () => {
  it('converts USD to whole Naira, rounded up', () => {
    expect(nairaAmountFor(2, 1450)).toBe(2900);
    expect(nairaAmountFor(2.5, 1450)).toBe(3625);
    expect(nairaAmountFor(0.01, 1450)).toBe(15);
  });

  it('never returns zero', () => {
    expect(nairaAmountFor(0.001, 100)).toBe(1);
  });
});

describe('minutesForUsd', () => {
  it('grants credits at the configured per-dollar rate', () => {
    expect(minutesForUsd(2, 30)).toBe(60);
    expect(minutesForUsd(4, 30)).toBe(120);
  });

  it('rounds to whole credits and never grants zero', () => {
    expect(minutesForUsd(0.1, 30)).toBe(3);
    expect(minutesForUsd(0.01, 30)).toBe(1);
  });
});

describe('fxStale', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  it('is fresh before the window elapses', () => {
    expect(fxStale(0, DAY_MS - 1, DAY_MS)).toBe(false);
  });

  it('is stale at the window boundary and beyond', () => {
    expect(fxStale(0, DAY_MS, DAY_MS)).toBe(true);
    expect(fxStale(0, DAY_MS + 1, DAY_MS)).toBe(true);
  });
});

describe('getFxRate', () => {
  it('serves the pinned override with margin and skips any fetch', async () => {
    config.deployment.billingEnabled = true;
    config.flutterwave.fxOverrideNgn = 1350;
    config.flutterwave.fxMarginNgn = 50;
    await expect(getFxRate()).resolves.toBe(1400);
  });
});

describe('shouldCredit', () => {
  const tx = {
    id: 42,
    tx_ref: 'om-1',
    amount: 1500,
    currency: 'NGN' as const,
    status: 'successful',
  };

  it('credits a successful matching charge', () => {
    expect(shouldCredit(tx, 'om-1', 1500)).toBe(true);
  });

  it('credits the current webhook status spelling (succeeded)', () => {
    expect(shouldCredit({ ...tx, status: 'succeeded' }, 'om-1', 1500)).toBe(true);
  });

  it('skips the amount check when the expected amount is unknown', () => {
    expect(shouldCredit(tx, 'om-1', null)).toBe(true);
    expect(shouldCredit(tx, 'om-1', 0)).toBe(true);
  });

  it('rejects a non-successful or mismatched transaction', () => {
    expect(shouldCredit({ ...tx, status: 'pending' }, 'om-1', 1500)).toBe(false);
    expect(shouldCredit({ ...tx, status: 'failed' }, 'om-1', 1500)).toBe(false);
    expect(shouldCredit({ ...tx, tx_ref: 'om-2' }, 'om-1', 1500)).toBe(false);
    expect(shouldCredit({ ...tx, currency: 'USD' }, 'om-1', 1500)).toBe(false);
  });

  it('rejects a charge for the wrong amount', () => {
    expect(shouldCredit({ ...tx, amount: 1499 }, 'om-1', 1500)).toBe(false);
  });
});

describe('disabled billing', () => {
  it('reports no FX rate when billing is off (no DB or provider calls)', async () => {
    config.deployment.billingEnabled = false;
    config.flutterwave.enabled = false;
    await expect(getFxRate()).resolves.toBeNull();
  });

  it('returns an empty billing snapshot when billing is off', async () => {
    config.deployment.billingEnabled = false;
    config.flutterwave.enabled = false;
    const snapshot = await getBilling('user-1');
    expect(snapshot.enabled).toBe(false);
    expect(snapshot.balanceMinutes).toBe(0);
    expect(snapshot.bundlesUsd).toEqual([]);
  });
});

describe('trial grant', () => {
  it('grants the configured trial to a new account then reads its balance', async () => {
    config.deployment.billingEnabled = true;
    config.deployment.freeTrialMinutes = 60;
    ownerAccessToken.mockReturnValue('owner-token');
    rpc.mockImplementation(async (fn: string) => {
      if (fn === 'billing_grant_trial') return { data: true, error: null };
      return { data: null, error: null };
    });
    from.mockResolvedValue({ data: { credits_minutes: 60 }, error: null });

    await expect(getBalance('user-1')).resolves.toBe(60);
    expect(rpc).toHaveBeenCalledWith('billing_grant_trial', {
      p_user_id: 'user-1',
      p_minutes: '60',
    });
  });

  it('returns the existing balance without touching the DB when there is no owner token', async () => {
    config.deployment.billingEnabled = true;
    ownerAccessToken.mockReturnValue(null);

    await expect(getBalance('user-1')).resolves.toBe(0);
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('grants the trial once in assertCredits, then lets the transcribe through', async () => {
    config.deployment.billingEnabled = true;
    config.deployment.freeTrialMinutes = 60;
    rpc
      .mockResolvedValueOnce({ data: false, error: null })
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: true, error: null });

    await expect(assertCredits('user-1', 1)).resolves.toBeNull();
    expect(rpc).toHaveBeenNthCalledWith(1, 'billing_assert_credits', {
      p_user_id: 'user-1',
      p_needed: '1',
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'billing_grant_trial', {
      p_user_id: 'user-1',
      p_minutes: '60',
    });
    expect(rpc).toHaveBeenNthCalledWith(3, 'billing_assert_credits', {
      p_user_id: 'user-1',
      p_needed: '1',
    });
  });

  it('rejects with 402 when a spent trial is the only balance', async () => {
    config.deployment.billingEnabled = true;
    config.deployment.freeTrialMinutes = 60;
    rpc
      .mockResolvedValueOnce({ data: false, error: null })
      .mockResolvedValueOnce({ error: { message: 'grant failed' } });

    const res = await assertCredits('user-1', 1);
    expect(res).toBeInstanceOf(Response);
    expect(res?.status).toBe(402);
  });

  it('does not attempt a grant when the trial is disabled', async () => {
    config.deployment.billingEnabled = true;
    config.deployment.freeTrialMinutes = 0;
    ownerAccessToken.mockReturnValue('owner-token');
    from.mockResolvedValue({ data: { credits_minutes: 12 }, error: null });

    await expect(getBalance('user-1')).resolves.toBe(12);
    expect(rpc).not.toHaveBeenCalledWith('billing_grant_trial', expect.anything());
  });
});

describe('debitUsage and retry logic', () => {
  it('calls billing_apply_usage once and succeeds immediately', async () => {
    config.deployment.billingEnabled = true;
    rpc.mockResolvedValue({ error: null });

    await debitUsage('user-1', 'ref-1', 10, 'ai');

    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('billing_apply_usage', {
      p_user_id: 'user-1',
      p_reference: 'ref-1',
      p_minutes: '10',
      p_kind: 'ai',
    });
  });

  it('retries on failure using configured delays and logs error on final fail', async () => {
    config.deployment.billingEnabled = true;
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    rpc.mockResolvedValue({ error: { message: 'DB down' } });

    const promise = debitUsage('user-1', 'ref-1', 10, 'ai');

    // Attempt 1 fails. Now waiting 250ms
    await vi.advanceTimersByTimeAsync(250);
    // Attempt 2 fails. Now waiting 750ms
    await vi.advanceTimersByTimeAsync(750);
    // Attempt 3 fails. Now waiting 2000ms
    await vi.advanceTimersByTimeAsync(2000);
    // Attempt 4 fails. Finished.
    await promise;

    expect(rpc).toHaveBeenCalledTimes(4);
    expect(consoleErrorSpy).toHaveBeenCalledWith('[billing] usage debit failed:', 'DB down');

    vi.useRealTimers();
    consoleErrorSpy.mockRestore();
  });
});

describe('chargeAiRun and refundAiRun', () => {
  it('charges credits when account has balance', async () => {
    config.deployment.billingEnabled = true;
    // 1st assertCredits (true)
    rpc.mockResolvedValueOnce({ data: true, error: null }); // assertCredits
    rpc.mockResolvedValueOnce({ error: null }); // debitUsage

    const res = await chargeAiRun('user-1', 'job-1');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.ownerId).toBe('user-1');
      expect(res.reference).toContain('ai:job-1:');
    }
  });

  it('denies the charge and returns 402 Response if user has no credits', async () => {
    config.deployment.billingEnabled = true;
    config.deployment.freeTrialMinutes = 0;
    rpc.mockResolvedValue({ data: false, error: null }); // assertCredits returns false

    const res = await chargeAiRun('user-1', 'job-1');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response).toBeInstanceOf(Response);
      expect(res.response.status).toBe(402);
    }
  });

  it('refunds an AI run with negative credits', async () => {
    config.deployment.billingEnabled = true;
    rpc.mockResolvedValue({ error: null });

    await refundAiRun('user-1', 'ref-1');

    expect(rpc).toHaveBeenCalledWith('billing_apply_usage', {
      p_user_id: 'user-1',
      p_reference: 'ai:refund:ref-1',
      p_minutes: `-${config.flutterwave.aiRunCredits}`,
      p_kind: 'ai',
    });
  });
});

describe('createPendingPayment and settlePayment', () => {
  it('creates a pending payment row via RPC', async () => {
    config.deployment.billingEnabled = true;
    rpc.mockResolvedValue({ data: true, error: null });

    const ok = await createPendingPayment('user-1', 'tx-ref-1', 5.0, 150, 7500);
    expect(ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('billing_create_payment', {
      p_user_id: 'user-1',
      p_tx_ref: 'tx-ref-1',
      p_usd_amount: '5',
      p_minutes: '150',
      p_naira_amount: '7500',
    });
  });

  it('settles a payment and returns the credited minutes', async () => {
    config.deployment.billingEnabled = true;
    rpc.mockResolvedValue({ data: '150', error: null });

    const minutes = await settlePayment('tx-ref-1');
    expect(minutes).toBe(150);
    expect(rpc).toHaveBeenCalledWith('billing_settle_payment', {
      p_tx_ref: 'tx-ref-1',
    });
  });
});

describe('resolvePendingPayments and resolveStalePayments', () => {
  it('returns 0 settled if billing is disabled or user token is missing', async () => {
    config.deployment.billingEnabled = false;
    await expect(resolvePendingPayments('user-1')).resolves.toEqual({ settled: 0 });

    config.deployment.billingEnabled = true;
    ownerAccessToken.mockReturnValue(null);
    await expect(resolvePendingPayments('user-1')).resolves.toEqual({ settled: 0 });
  });

  it('resolves pending payments successfully', async () => {
    config.deployment.billingEnabled = true;
    ownerAccessToken.mockReturnValue('user-token');

    // Mock payments query result
    from.mockResolvedValue({
      data: [{ tx_ref: 'tx-ref-1' }],
      error: null,
    });

    // verifyTransactionByReference mock
    verifyTransactionByReference.mockResolvedValue({
      id: 999,
      tx_ref: 'tx-ref-1',
      status: 'successful',
      currency: 'NGN',
      amount: 7500,
    });

    // expectedNairaFor mock (billing_expected_amount)
    rpc.mockResolvedValueOnce({ data: 7500, error: null });
    // settlePayment mock (billing_settle_payment)
    rpc.mockResolvedValueOnce({ data: '150', error: null });

    const result = await resolvePendingPayments('user-1');
    expect(result).toEqual({ settled: 150 });

    expect(verifyTransactionByReference).toHaveBeenCalledWith('tx-ref-1');
    expect(rpc).toHaveBeenNthCalledWith(1, 'billing_expected_amount', {
      p_tx_ref: 'tx-ref-1',
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'billing_settle_payment', {
      p_tx_ref: 'tx-ref-1',
    });
  });

  it('resolves stale payments successfully via sweep', async () => {
    config.deployment.billingEnabled = true;

    // rpc calls:
    // 1st: billing_stale_payments
    rpc.mockResolvedValueOnce({
      data: ['tx-ref-stale'],
      error: null,
    });

    verifyTransactionByReference.mockResolvedValue({
      id: 888,
      tx_ref: 'tx-ref-stale',
      status: 'successful',
      currency: 'NGN',
      amount: 4500,
    });

    // 2nd: billing_expected_amount
    rpc.mockResolvedValueOnce({ data: 4500, error: null });
    // 3rd: billing_settle_payment
    rpc.mockResolvedValueOnce({ data: '90', error: null });

    const result = await resolveStalePayments(30);
    expect(result).toEqual({ settled: 90 });

    expect(rpc).toHaveBeenNthCalledWith(1, 'billing_stale_payments', {
      p_older_than_minutes: '30',
    });
    expect(verifyTransactionByReference).toHaveBeenCalledWith('tx-ref-stale');
    expect(rpc).toHaveBeenNthCalledWith(2, 'billing_expected_amount', {
      p_tx_ref: 'tx-ref-stale',
    });
    expect(rpc).toHaveBeenNthCalledWith(3, 'billing_settle_payment', {
      p_tx_ref: 'tx-ref-stale',
    });
  });
});
