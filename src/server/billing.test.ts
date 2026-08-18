import { afterEach, describe, expect, it } from 'vitest';

import { config } from './config';
import {
  effectiveRate,
  fxStale,
  getBilling,
  getFxRate,
  minutesForUsd,
  nairaAmountFor,
  shouldCredit,
} from './billing';

const ORIGINAL_BILLING_ENABLED = config.deployment.billingEnabled;
const ORIGINAL_FX_OVERRIDE = config.flutterwave.fxOverrideNgn;
const ORIGINAL_FX_MARGIN = config.flutterwave.fxMarginNgn;

afterEach(() => {
  config.deployment.billingEnabled = ORIGINAL_BILLING_ENABLED;
  config.flutterwave.fxOverrideNgn = ORIGINAL_FX_OVERRIDE;
  config.flutterwave.fxMarginNgn = ORIGINAL_FX_MARGIN;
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
