import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

import { config } from './config';
import { apiError } from './http';
import { ownerAccessToken } from './supabaseStore';
import {
  fetchUsdToNgnRate,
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

/** Prepaid credits granted for a USD amount. */
export function minutesForUsd(usdAmount: number, creditsPerUsd: number): number {
  return Math.max(1, Math.round(usdAmount * creditsPerUsd));
}

/** True when a cached FX rate is past its freshness window. */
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
  return config.flutterwave.enabled;
}

function rpcClient(token: string | null = null): SupabaseClient {
  return createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  });
}

/**
 * The effective USD->NGN rate (raw Flutterwave rate + margin) for today,
 * refreshed from Flutterwave at most once a day. Returns the last known rate
 * when a refresh fails (fail-open), or null when there is no rate at all yet.
 */
export async function getFxRate(now: number = Date.now()): Promise<number | null> {
  if (!billingEnabled()) return null;

  if (fxMemoryCache && now - fxMemoryCache.at < FX_MEMORY_TTL_MS) {
    return fxMemoryCache.rate;
  }

  const db = rpcClient();
  const { data: stored, error: storedError } = await db.rpc('billing_get_fx');
  const storedRate = stored ? Number((stored as { rate?: unknown }).rate) : NaN;

  if (!storedError && Number.isFinite(storedRate) && storedRate > 0) {
    const fetchedAt = new Date((stored as { fetchedAt?: unknown }).fetchedAt as string).getTime();
    if (!fxStale(fetchedAt, now, FX_TTL_MS)) {
      const rate = effectiveRate(storedRate, config.flutterwave.fxMarginNgn);
      fxMemoryCache = { rate, at: now };
      return rate;
    }
  }

  // Stale or missing: one daily call to Flutterwave, persisted for everyone.
  try {
    const raw = await fetchUsdToNgnRate();
    await db.rpc('billing_set_fx', { p_rate: String(raw) });
    const rate = effectiveRate(raw, config.flutterwave.fxMarginNgn);
    fxMemoryCache = { rate, at: now };
    return rate;
  } catch (err) {
    if (Number.isFinite(storedRate) && storedRate > 0) {
      const rate = effectiveRate(storedRate, config.flutterwave.fxMarginNgn);
      fxMemoryCache = { rate, at: now };
      return rate;
    }
    console.error('[billing] fx rate refresh failed:', err);
    return null;
  }
}

/** The account's remaining credits, 0 when unknown. */
export async function getBalance(userId: string): Promise<number> {
  if (!billingEnabled()) return 0;
  const token = ownerAccessToken(userId);
  if (!token) return 0;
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
 * allows when billing is off.
 */
export async function assertCredits(userId: string, needed: number): Promise<Response | null> {
  if (!billingEnabled() || userId == null) return null;
  const { data, error } = await rpcClient().rpc('billing_assert_credits', {
    p_user_id: userId,
    p_needed: String(needed),
  });
  // Fail open on a database hiccup so the app stays usable.
  if (error || data !== true) {
    if (error) console.error('[billing] credit check failed:', error.message);
    return apiError(
      402,
      'out_of_credits',
      needed > 1
        ? `This needs ${needed} credits. Add credits to continue.`
        : 'You are out of credits. Add credits to continue.',
    );
  }
  return null;
}

/**
 * The workspace owner for a share token, so share-driven AI runs are billed to
 * the account that owns the workspace rather than the visitor.
 */
export async function getShareOwner(shareToken: string): Promise<string | null> {
  const { data, error } = await rpcClient().rpc('share_owner', { p_token: shareToken });
  return !error && typeof data === 'string' && data ? data : null;
}

/** Hard credit gate for generating minutes from a shared workspace. */
export async function assertShareOwnerCredits(
  shareToken: string,
  needed: number,
): Promise<Response | null> {
  if (!billingEnabled()) return null;
  const owner = await getShareOwner(shareToken);
  return assertCredits(owner ?? '', needed);
}

/**
 * Applies a usage charge (positive minutes) or refund (negative minutes).
 * Idempotent on the reference server-side, so a retried run never double-charges.
 */
export async function debitUsage(
  userId: string,
  reference: string,
  minutes: number,
  kind: BillingKind,
): Promise<void> {
  if (!billingEnabled() || userId == null) return;
  const { error } = await rpcClient().rpc('billing_apply_usage', {
    p_user_id: userId,
    p_reference: reference,
    p_minutes: String(minutes),
    p_kind: kind,
  });
  if (error) console.error('[billing] usage debit failed:', error.message);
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

/** Marks a checkout failed (Flutterwave charge.failed notification). */
export async function markPaymentFailed(txRef: string): Promise<void> {
  if (!billingEnabled()) return;
  const { error } = await rpcClient().rpc('billing_mark_payment_failed', { p_tx_ref: txRef });
  if (error) console.error('[billing] mark payment failed:', error.message);
}

/** The Naira amount a checkout was issued at, or null when unknown. */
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

/** Full billing view for the signed-in account (balance + pricing + FX). */
export async function getBilling(userId: string): Promise<BillingSnapshot> {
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
  const fx = await getFxRate();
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
  return config.flutterwave.enabled
    ? {
        enabled: true,
        currency: config.flutterwave.currency,
        creditsPerUsd: config.flutterwave.creditsPerUsd,
        aiRunCredits: config.flutterwave.aiRunCredits,
        minPurchaseUsd: config.flutterwave.minPurchaseUsd,
        bundlesUsd: config.flutterwave.bundlesUsd,
      }
    : { enabled: false };
}
