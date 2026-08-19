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
        }),
      }),
    }),
  }),
}));

vi.mock('./supabaseStore', () => ({
  ownerAccessToken: (ownerId: string | null) => ownerAccessToken(ownerId),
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
} from './billing';

const ORIGINAL_BILLING_ENABLED = config.deployment.billingEnabled;
const ORIGINAL_FREE_TRIAL = config.deployment.freeTrialMinutes;
const ORIGINAL_FX_OVERRIDE = config.flutterwave.fxOverrideNgn;
const ORIGINAL_FX_MARGIN = config.flutterwave.fxMarginNgn;

afterEach(() => {
  config.deployment.billingEnabled = ORIGINAL_BILLING_ENABLED;
  config.deployment.freeTrialMinutes = ORIGINAL_FREE_TRIAL;
  config.flutterwave.fxOverrideNgn = ORIGINAL_FX_OVERRIDE;
  config.flutterwave.fxMarginNgn = ORIGINAL_FX_MARGIN;
  rpc.mockReset();
  from.mockReset();
  ownerAccessToken.mockReset();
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
    expect(config.flutterwave.enabled).toBe(false);
    await expect(getFxRate()).resolves.toBeNull();
  });

  it('returns an empty billing snapshot when billing is off', async () => {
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
