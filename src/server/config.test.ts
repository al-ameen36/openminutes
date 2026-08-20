import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ENV_SNAPSHOT = { ...process.env };

beforeEach(() => {
  process.env = { ...ENV_SNAPSHOT };
});

afterEach(() => {
  process.env = { ...ENV_SNAPSHOT };
  vi.resetModules();
});

describe('config module', () => {
  it('rejects an unknown DEPLOYMENT_TYPE at boot', async () => {
    process.env.DEPLOYMENT_TYPE = 'staging';
    await expect(import('./config')).rejects.toThrow(/Invalid value for DEPLOYMENT_TYPE/);
  });

  it('parses a positive FREE_TRIAL_MINUTES as the trial grant', async () => {
    process.env.DEPLOYMENT_TYPE = 'beta';
    process.env.FREE_TRIAL_MINUTES = '75';
    const { config } = await import('./config');
    expect(config.deployment.freeTrialMinutes).toBe(75);
  });

  it('accepts zero FREE_TRIAL_MINUTES as disabled', async () => {
    process.env.DEPLOYMENT_TYPE = 'beta';
    process.env.FREE_TRIAL_MINUTES = '0';
    const { config } = await import('./config');
    expect(config.deployment.freeTrialMinutes).toBe(0);
  });

  it('rejects a non-numeric FREE_TRIAL_MINUTES', async () => {
    process.env.DEPLOYMENT_TYPE = 'beta';
    process.env.FREE_TRIAL_MINUTES = 'abc';
    await expect(import('./config')).rejects.toThrow(/expected a non-negative number/);
  });

  it('rejects a negative FREE_TRIAL_MINUTES', async () => {
    process.env.DEPLOYMENT_TYPE = 'beta';
    process.env.FREE_TRIAL_MINUTES = '-5';
    await expect(import('./config')).rejects.toThrow(/expected a non-negative number/);
  });

  it('enables billing only outside the test deployment type', async () => {
    process.env.DEPLOYMENT_TYPE = 'test';
    let { config } = await import('./config');
    expect(config.deployment.billingEnabled).toBe(false);
    vi.resetModules();

    process.env.DEPLOYMENT_TYPE = 'beta';
    ({ config } = await import('./config'));
    expect(config.deployment.billingEnabled).toBe(true);
  });

  it('rejects a malformed FLUTTERWAVE_BUNDLES_USD entry', async () => {
    process.env.DEPLOYMENT_TYPE = 'beta';
    process.env.FLUTTERWAVE_BUNDLES_USD = '2:60,oops:120';
    await expect(import('./config')).rejects.toThrow(/Invalid value for FLUTTERWAVE_BUNDLES_USD/);
  });

  it('sorts bundles by price ascending', async () => {
    process.env.DEPLOYMENT_TYPE = 'beta';
    process.env.FLUTTERWAVE_BUNDLES_USD = '6:180,2:60,4:120';
    const { config } = await import('./config');
    expect(config.flutterwave.bundlesUsd.map((b) => b.usd)).toEqual([2, 4, 6]);
  });

  it('rejects an out-of-range SENTRY_TRACES_SAMPLE_RATE', async () => {
    process.env.SENTRY_TRACES_SAMPLE_RATE = '1.5';
    await expect(import('./config')).rejects.toThrow(/expected a number in \[0,1\]/);
  });

  it('parses a valid SENTRY_TRACES_SAMPLE_RATE', async () => {
    process.env.SENTRY_TRACES_SAMPLE_RATE = '0.25';
    const { config } = await import('./config');
    expect(config.observability.sentryTracesSampleRate).toBe(0.25);
  });

  it('rejects a non-positive SPEECHMATICS_POLL_TIMEOUT_MS', async () => {
    process.env.SPEECHMATICS_POLL_TIMEOUT_MS = '0';
    await expect(import('./config')).rejects.toThrow(/expected a positive number/);
  });

  it('requires SUPABASE_SECRET_KEY in supabase mode', async () => {
    process.env.SUPABASE_URL = 'https://proj.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'pk';
    process.env.SUPABASE_SECRET_KEY = '';
    await expect(import('./config')).rejects.toThrow(/SUPABASE_SECRET_KEY is required/);
  });

  it('flips storage mode and supabaseMode with supabase env vars', async () => {
    process.env.SUPABASE_URL = 'https://proj.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'pk';
    process.env.SUPABASE_SECRET_KEY = 'sk';
    const { config, supabaseMode } = await import('./config');
    expect(supabaseMode).toBe(true);
    expect(config.storage.mode).toBe('supabase');
  });
});
