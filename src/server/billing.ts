import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

import { config } from './config';
import { apiError } from './http';
import { ownerAccessToken } from './supabaseStore';
import { transientFetch } from './transientFetch';
import {
  fetchPublicUsdToNgnRate,
  fetchUsdToNgnRate,
  plausibleUsdToNgnRate,
  verifyTransactionByReference,
  type FlutterwaveTransaction,
} from './flutterwave';
import type { BillingSnapshot } from '~/shared/billing';

/**
 * Billing for prepaid minute credits (Flutterwave, charged in Naira).
 *
 * All writes go through the SECURITY DEFINER functions from migration 0005,
 * so the webhook can credit an account and the background transcription run
 * can debit it without a signed-in token; reads of the account's own rows go
 * through RLS as the signed-in account. Billing is a no-op when
 * `config.flutterwave.enabled` is false (no secret key, or guest/legacy mode):
 * no debits, no credit checks — the pre-billing behavior.
 */

export type BillingKind = 'transcribe' | 'ai';

/** The effective Naira rate for 1 USD: the daily Flutterwave rate + margin. */
export function effectiveRate(rawRate: number, marginNgn: number): number {
  return rawRate + marginNgn;
}

/** Whole-naira amount for a checkout, rounded up (never zero). */
export function nairaAmountFor(usdAmount: number, rate: number): number {
  return Math.max(1, Math.ceil(usdAmount * rate));
}

export function minutesForUsd(usdAmount: number, creditsPerUsd: number): number {
  return Math.max(1, Math.round(usdAmount * creditsPerUsd));
}

export function fxStale(fetchedAt: number, now: number, ttlMs: number): boolean {
  return now - fetchedAt >= ttlMs;
}

/**
 * Whether a verified Flutterwave transaction matches the checkout we recorded:
 * it must be successful, carry the same reference and currency, and — when the
 * checkout recorded a Naira amount — be for exactly that amount. A null or
 * zero expected amount (checkouts created before migration 0006) skips the
 * amount check.
 */
export function shouldCredit(
  tx: FlutterwaveTransaction,
  txRef: string,
  expectedNaira: number | null,
): boolean {
  if (!(tx.status === 'successful' || tx.status === 'succeeded') || tx.tx_ref !== txRef) {
    return false;
  }
  if (tx.currency !== config.flutterwave.currency) return false;
  if (expectedNaira != null && expectedNaira > 0 && Math.round(tx.amount) !== expectedNaira) {
    return false;
  }
  return true;
}

// The daily rate is persisted in Supabase so a single fetch serves every
// serverless instance; the short in-memory cache just spares the DB between
// requests within one process.
const FX_TTL_MS = 24 * 60 * 60 * 1000;
const FX_MEMORY_TTL_MS = 5 * 60 * 1000;

/** Cap on how many checkouts a single resolve pass re-verifies. */
const MAX_RESOLVE_REFS = 100;

let fxMemoryCache: { rate: number; at: number } | null = null;

function billingEnabled(): boolean {
  return config.deployment.billingEnabled;
}

/**
 * Supabase client for billing calls. The SECURITY DEFINER RPCs are revoked
 * from the anon key (migration 0014), so they run as the service role; RLS
 * reads pass the account's recorded token instead.
 *
 * With Supabase's new key format (sb_secret_…) the apikey header IS the auth
 * mechanism — PostgREST rejects requests where apikey and the Authorization
 * bearer don't match. For service-role calls we therefore use the service role
 * key as the second createClient arg (which supabase-js puts in both apikey
 * and Authorization automatically). For user JWTs (real JWTs) the classic
 * publishableKey-as-apikey + JWT-as-bearer pattern still works fine.
 */
function rpcClient(token: string | null = null): SupabaseClient {
  const isUserJwt = token !== null;
  const apiKey = isUserJwt ? config.supabase.publishableKey : config.supabase.serviceRoleKey;
  return createClient(config.supabase.url, apiKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: transientFetch,
      ...(isUserJwt && token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    },
  });
}

/**
 * The effective USD->NGN rate (raw Flutterwave rate + margin) for today,
 * refreshed from Flutterwave at most once a day. Returns the last known rate
 * when a refresh fails (fail-open), or null when there is no rate at all yet.
 * Pass `allowFetch: false` from consumers that must not trigger a provider
 * call (e.g. the credits badge on non-billing pages): they get the last known
 * plausible rate — stale or not — without fetching.
 */
export async function getFxRate(
  now: number = Date.now(),
  options: { allowFetch?: boolean } = {},
): Promise<number | null> {
  if (!billingEnabled()) return null;

  // A pinned rate (test-mode deployments with sandbox keys) skips the fetch.
  const pinned = config.flutterwave.fxOverrideNgn;
  if (pinned !== null && pinned > 0) {
    return effectiveRate(pinned, config.flutterwave.fxMarginNgn);
  }

  if (fxMemoryCache && now - fxMemoryCache.at < FX_MEMORY_TTL_MS) {
    return fxMemoryCache.rate;
  }

  const db = rpcClient();
  const { data: stored, error: storedError } = await db.rpc('billing_get_fx');
  const storedRate = stored ? Number((stored as { rate?: unknown }).rate) : NaN;

  // The stored rate is only usable if it plausibly represents NGN-per-USD:
  // Flutterwave's sandbox returns a ~1:1 stub that must not be trusted or
  // served, even though it was persisted by an earlier fetch.
  if (!storedError && plausibleUsdToNgnRate(storedRate)) {
    const fetchedAt = new Date((stored as { fetchedAt?: unknown }).fetchedAt as string).getTime();
    if (!fxStale(fetchedAt, now, FX_TTL_MS)) {
      const rate = effectiveRate(storedRate, config.flutterwave.fxMarginNgn);
      fxMemoryCache = { rate, at: now };
      return rate;
    }
  }

  // Consumers that must not hit Flutterwave (credits badge on non-billing
  // pages) serve the last known plausible rate instead of fetching.
  if (options.allowFetch === false && plausibleUsdToNgnRate(storedRate)) {
    const rate = effectiveRate(storedRate, config.flutterwave.fxMarginNgn);
    fxMemoryCache = { rate, at: now };
    return rate;
  }

  // Stale or missing: one daily call to Flutterwave, persisted for everyone.
  // Sandbox keys return an implausible ~1:1 stub, so fall back to the public
  // FX source when Flutterwave cannot produce a plausible rate.
  try {
    let raw: number;
    try {
      raw = await fetchUsdToNgnRate();
    } catch (err) {
      console.warn('[billing] Flutterwave rate unavailable, using public FX fallback:', err);
      raw = await fetchPublicUsdToNgnRate();
    }
    await db.rpc('billing_set_fx', { p_rate: String(raw) });
    const rate = effectiveRate(raw, config.flutterwave.fxMarginNgn);
    fxMemoryCache = { rate, at: now };
    return rate;
  } catch (err) {
    if (plausibleUsdToNgnRate(storedRate)) {
      const rate = effectiveRate(storedRate, config.flutterwave.fxMarginNgn);
      fxMemoryCache = { rate, at: now };
      return rate;
    }
    console.error('[billing] fx rate refresh failed:', err);
    return null;
  }
}

/**
 * The account's remaining credits, 0 when unknown. A brand-new account (no
 * row yet) is seeded with the free trial on first read, so the trial shows up
 * on the billing page the moment it's opened — not just after the first
 * transcription attempt. Idempotent: accounts with an existing row are never
 * re-granted.
 */
export async function getBalance(userId: string): Promise<number> {
  if (!billingEnabled()) return 0;
  const token = ownerAccessToken(userId);
  if (!token) return 0;

  const trialMinutes = config.deployment.freeTrialMinutes;
  if (trialMinutes > 0) {
    const grant = await rpcClient().rpc('billing_grant_trial', {
      p_user_id: userId,
      p_minutes: String(trialMinutes),
    });
    if (grant.error) {
      console.error('[billing] trial grant failed:', grant.error.message);
    }
  }

  const { data, error } = await rpcClient(token)
    .from('billing_accounts')
    .select('credits_minutes')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return 0;
  return Number(data.credits_minutes) || 0;
}

/**
 * Hard credit gate for a paid action. Returns a 402 Response when the account
 * cannot afford `needed` credits, or null to let the request through. Always
 * allows when billing is off. A brand-new account (no billing_accounts row
 * yet) is granted the free trial minutes on first use, so signup is
 * side-effect free and the trial only appears once the user actually transcribes.
 */
export async function assertCredits(userId: string, needed: number): Promise<Response | null> {
  if (!billingEnabled() || userId == null) return null;
  const { data, error } = await rpcClient().rpc('billing_assert_credits', {
    p_user_id: userId,
    p_needed: String(needed),
  });
  if (!error && data === true) return null;
  if (error) console.error('[billing] credit check failed:', error.message);

  // No account row (or not enough credits) and a trial is configured: grant it
  // once, then re-check. The grant is a no-op for accounts that already exist,
  // so a spent trial or a paid account is never credited twice.
  const trialMinutes = config.deployment.freeTrialMinutes;
  if (trialMinutes > 0) {
    const grant = await rpcClient().rpc('billing_grant_trial', {
      p_user_id: userId,
      p_minutes: String(trialMinutes),
    });
    if (!grant.error) {
      const retry = await rpcClient().rpc('billing_assert_credits', {
        p_user_id: userId,
        p_needed: String(needed),
      });
      if (!retry.error && retry.data === true) return null;
    }
  }

  return apiError(
    402,
    'out_of_credits',
    needed > 1
      ? `This needs ${needed} credits. Add credits to continue.`
      : 'You are out of credits. Add credits to continue.',
  );
}

/**
 * Whether the account currently holds at least `needed` credits. Unlike
 * `assertCredits` this never grants the trial (that's the API gate's job) and
 * returns a boolean for the background transcription run, which must not spend
 * Speechmatics minutes on a meeting the account can't afford. No-op (true)
 * when billing is off.
 */
export async function hasCredits(userId: string | null, needed: number): Promise<boolean> {
  if (!billingEnabled() || userId == null) return true;
  const { data, error } = await rpcClient().rpc('billing_assert_credits', {
    p_user_id: userId,
    p_needed: String(needed),
  });
  if (error) {
    console.error('[billing] credit check failed:', error.message);
    return false;
  }
  return data === true;
}

/**
 * The workspace owner for a share token, so share-driven AI runs are billed to
 * the account that owns the workspace rather than the visitor.
 */
export async function getShareOwner(shareToken: string): Promise<string | null> {
  const { data, error } = await rpcClient().rpc('share_owner', { p_token: shareToken });
  return !error && typeof data === 'string' && data ? data : null;
}

/**
 * Applies a usage charge (positive minutes) or refund (negative minutes).
 * Idempotent on the reference server-side, so a retried run never double-charges.
 * Transient failures are retried a few times — a lost debit is free
 * transcription otherwise — but the job is not failed on a final miss: the
 * transcript already landed, and the hourly sweep reconciles nothing for usage,
 * so a retry is strictly better than silence.
 *
 * The check and debit are not atomic, so concurrent runs can both pass the
 * affordability gate and the balance is clamped at zero on the later debit.
 */
export async function debitUsage(
  userId: string,
  reference: string,
  minutes: number,
  kind: BillingKind,
): Promise<void> {
  if (!billingEnabled() || userId == null) return;
  const attempt = async (): Promise<string | null> => {
    const { error } = await rpcClient().rpc('billing_apply_usage', {
      p_user_id: userId,
      p_reference: reference,
      p_minutes: String(minutes),
      p_kind: kind,
    });
    return error?.message ?? null;
  };

  const RETRY_DELAYS_MS = [250, 750, 2000];
  let message: string | null = await attempt();
  for (const delay of RETRY_DELAYS_MS) {
    if (message === null) return;
    await new Promise((resolve) => setTimeout(resolve, delay));
    message = await attempt();
  }
  if (message !== null) console.error('[billing] usage debit failed:', message);
}

/** Records a checkout so the webhook knows how many minutes to credit. */
export async function createPendingPayment(
  userId: string,
  txRef: string,
  usdAmount: number,
  minutes: number,
  nairaAmount: number,
): Promise<boolean> {
  if (!billingEnabled() || userId == null) return false;
  const { data, error } = await rpcClient().rpc('billing_create_payment', {
    p_user_id: userId,
    p_tx_ref: txRef,
    p_usd_amount: String(usdAmount),
    p_minutes: String(minutes),
    p_naira_amount: String(nairaAmount),
  });
  if (error) {
    console.error('[billing] create payment failed:', error.message);
    return false;
  }
  return data === true;
}

/** Settles a paid checkout; returns the credited minutes (0 = already settled). */
export async function settlePayment(txRef: string): Promise<number> {
  if (!billingEnabled()) return 0;
  const { data, error } = await rpcClient().rpc('billing_settle_payment', {
    p_tx_ref: txRef,
  });
  if (error) {
    console.error('[billing] settle payment failed:', error.message);
    return 0;
  }
  return Number(data) || 0;
}

export async function markPaymentFailed(txRef: string): Promise<void> {
  if (!billingEnabled()) return;
  const { error } = await rpcClient().rpc('billing_mark_payment_failed', { p_tx_ref: txRef });
  if (error) console.error('[billing] mark payment failed:', error.message);
}

export async function expectedNairaFor(txRef: string): Promise<number | null> {
  if (!billingEnabled()) return null;
  const { data, error } = await rpcClient().rpc('billing_expected_amount', { p_tx_ref: txRef });
  if (error || data == null) return null;
  return Number(data);
}

/** Settles a verified transaction only when it matches the recorded checkout. */
async function settleVerified(txRef: string, tx: FlutterwaveTransaction): Promise<number> {
  const expected = await expectedNairaFor(txRef);
  return shouldCredit(tx, txRef, expected) ? settlePayment(txRef) : 0;
}

/** Re-verifies a list of references against Flutterwave and settles matches. */
async function settleRefs(txRefs: string[]): Promise<{ settled: number }> {
  let settled = 0;
  for (const txRef of txRefs) {
    try {
      const tx = await verifyTransactionByReference(txRef);
      settled += await settleVerified(txRef, tx);
    } catch (err) {
      console.error(`[billing] resolve ${txRef} failed:`, err);
    }
  }
  return { settled };
}

/**
 * Backup reconciliation for the signed-in account: re-checks its pending and
 * failed checkouts against Flutterwave and settles any that actually went
 * through. Called right after a payment redirect (in case the webhook was
 * late or lost), as a complement to the hourly sweep.
 */
export async function resolvePendingPayments(userId: string): Promise<{ settled: number }> {
  if (!billingEnabled() || userId == null) return { settled: 0 };
  const token = ownerAccessToken(userId);
  if (!token) return { settled: 0 };
  const { data, error } = await rpcClient(token)
    .from('billing_payments')
    .select('tx_ref')
    .eq('user_id', userId)
    .in('status', ['pending', 'failed']);
  if (error) {
    console.error('[billing] resolve list failed:', error.message);
    return { settled: 0 };
  }
  return settleRefs((data ?? []).map((row) => row.tx_ref as string).slice(0, MAX_RESOLVE_REFS));
}

/**
 * Hourly sweep: re-verifies every pending/failed checkout older than
 * `olderThanMinutes` across all accounts and settles those that succeeded.
 */
export async function resolveStalePayments(olderThanMinutes: number): Promise<{ settled: number }> {
  if (!billingEnabled()) return { settled: 0 };
  const { data, error } = await rpcClient().rpc('billing_stale_payments', {
    p_older_than_minutes: String(olderThanMinutes),
  });
  if (error) {
    console.error('[billing] stale payments list failed:', error.message);
    return { settled: 0 };
  }
  const refs = Array.isArray(data) ? (data as string[]) : [];
  return settleRefs(refs.slice(0, MAX_RESOLVE_REFS));
}

/**
 * Debits one LLM structured-minutes run up front for the paying account and
 * returns the reference to use for a refund if the run fails. When billing is
 * off the charge is a no-op but still yields a unique reference. Returns a 402
 * Response when the account can't afford the run.
 */
export async function chargeAiRun(
  userId: string,
  jobId: string,
): Promise<{ ok: true; ownerId: string; reference: string } | { ok: false; response: Response }> {
  const needed = config.flutterwave.aiRunCredits;
  const denied = await assertCredits(userId, needed);
  if (denied) return { ok: false, response: denied };
  const reference = `ai:${jobId}:${randomUUID()}`;
  await debitUsage(userId, reference, needed, 'ai');
  return { ok: true, ownerId: userId, reference };
}

/** Refunds a failed AI run (idempotent per reference). */
export async function refundAiRun(userId: string, reference: string): Promise<void> {
  if (!billingEnabled() || userId == null) return;
  await debitUsage(userId, `ai:refund:${reference}`, -config.flutterwave.aiRunCredits, 'ai');
}

export type { BillingSnapshot };

/**
 * The user's billing snapshot. Pass `refreshFx: true` only when the caller is
 * the billing page, so a stale or missing rate triggers the one daily
 * Flutterwave fetch; other surfaces (credits badge) read the last known rate.
 */
export async function getBilling(
  userId: string,
  options: { refreshFx?: boolean } = {},
): Promise<BillingSnapshot> {
  if (!billingEnabled()) {
    return {
      enabled: false,
      balanceMinutes: 0,
      currency: config.flutterwave.currency,
      fxRateNgn: null,
      creditsPerUsd: config.flutterwave.creditsPerUsd,
      aiRunCredits: config.flutterwave.aiRunCredits,
      minPurchaseUsd: config.flutterwave.minPurchaseUsd,
      bundlesUsd: [],
    };
  }
  const fx = await getFxRate(Date.now(), { allowFetch: options.refreshFx });
  const balance = await getBalance(userId);
  return {
    enabled: true,
    balanceMinutes: balance,
    currency: config.flutterwave.currency,
    fxRateNgn: fx,
    creditsPerUsd: config.flutterwave.creditsPerUsd,
    aiRunCredits: config.flutterwave.aiRunCredits,
    minPurchaseUsd: config.flutterwave.minPurchaseUsd,
    bundlesUsd: config.flutterwave.bundlesUsd.map((bundle) => ({
      ...bundle,
      naira: fx === null ? null : nairaAmountFor(bundle.usd, fx),
    })),
  };
}

/** The billing surface exposed via getAppConfig (static, no balance/FX). */
export function publicBillingConfig() {
  return config.deployment.billingEnabled
    ? {
        enabled: true,
        currency: config.flutterwave.currency,
        creditsPerUsd: config.flutterwave.creditsPerUsd,
        aiRunCredits: config.flutterwave.aiRunCredits,
        minPurchaseUsd: config.flutterwave.minPurchaseUsd,
        bundlesUsd: config.flutterwave.bundlesUsd,
        freeTrialMinutes: config.deployment.freeTrialMinutes,
      }
    : { enabled: false };
}
