import { describe, expect, it } from 'vitest';

import { config } from './config';
import {
  effectiveRate,
  fxStale,
  getBilling,
  getFxRate,
  minutesForUsd,
  nairaAmountFor,
} from './billing';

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
