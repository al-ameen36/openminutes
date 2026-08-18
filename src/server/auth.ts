import { createHash, timingSafeEqual } from 'node:crypto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { config } from './config';
import { rememberOwnerToken } from './supabaseStore';
import { transientFetch } from './transientFetch';
import { apiError } from './http';
import { enforceRateLimit, userRateLimitKey, type RateLimitOptions } from './rateLimit';
import { capMap } from './capMap';

export function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Constant-time comparison of two plain strings (safe against timing leaks). */
export function secureEquals(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/** The signed-in account (or guest/system identity when Supabase is off). */
export type AuthUser = {
  /** Supabase user id, or null for guest/system mode. */
  id: string | null;
  email: string | null;
  /** Verified Supabase access token; null in legacy/guest mode. Recorded so
   * Supabase-mode writes can act as this account under RLS. */
  token: string | null;
};

/**
 * Supabase client used to verify bearer/JWT access tokens server-side. The
 * official guidance is `getUser()` (revalidates with the Auth server) rather
 * than `getSession()` (which would accept forged cookies/JWTs without
 * checking the signature or revocation).
 */
const supabase: SupabaseClient | null = config.supabase.enabled
  ? createClient(config.supabase.url, config.supabase.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      // A cold start can make the first outbound request fail at the network
      // layer; retrying there keeps a valid session from ever looking rejected.
      global: { fetch: transientFetch },
    })
  : null;

// Throttle verification: the same token hitting many API calls shouldn't hit
// the Auth server once a call. Cache is keyed on the token and short-lived.
// Transient "could not reach the Auth server" failures get their own short
// negative cache so a polling client can't stampede the Auth server during a
// blip — but the blip must never look like a rejected token (see below).
const MAX_VERIFY_ENTRIES = 200;
const VERIFY_TTL_MS = 60 * 1000;
const VERIFY_UNAVAILABLE_TTL_MS = 10 * 1000;

type VerifyCacheEntry =
  | { kind: 'ok'; user: AuthUser; expiresAt: number }
  | { kind: 'unavailable'; expiresAt: number };

const verifyCache = new Map<string, VerifyCacheEntry>();

function jwtExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    const json = Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
      'utf8',
    );
    const exp = (JSON.parse(json) as { exp?: number }).exp;
    return Number.isFinite(exp) ? (exp as number) * 1000 : null;
  } catch {
    return null;
  }
}

export const SYSTEM_USER: AuthUser = { id: null, email: null, token: null };

/** Result of checking a bearer token against the Auth server.
 * `invalid` means the Auth server judged the token bad (expired/revoked).
 * `unavailable` means we could not get an answer (network/timeout/5xx) — the
 * token may well be fine, so callers must NOT log the user out on this. */
export type VerifyResult =
  | { status: 'ok'; user: AuthUser }
  | { status: 'invalid' }
  | { status: 'unavailable' };

/** Whether a `getUser()` error means "the Auth server couldn't be reached" (a
 * transient condition that says nothing about the token) rather than "this
 * token was rejected". Network failures and 5xx are transient; a 4xx verdict
 * from the Auth server is a real rejection. */
export function isTransientAuthError(error: { name?: string; status?: number }): boolean {
  if (error.name === 'AuthRetryableFetchError') return true;
  return error.status === undefined || error.status === 0 || error.status >= 500;
}

function cacheUnavailable(token: string): void {
  verifyCache.set(token, {
    kind: 'unavailable',
    expiresAt: Date.now() + VERIFY_UNAVAILABLE_TTL_MS,
  });
  capMap(verifyCache, MAX_VERIFY_ENTRIES);
}

async function verifySupabaseUser(token: string): Promise<VerifyResult> {
  const cached = verifyCache.get(token);
  if (cached) {
    if (cached.expiresAt > Date.now()) {
      return cached.kind === 'ok' ? { status: 'ok', user: cached.user } : { status: 'unavailable' };
    }
    verifyCache.delete(token);
  }
  if (!supabase) return { status: 'invalid' };

  let result;
  try {
    result = await supabase.auth.getUser(token);
  } catch {
    // getUser() can throw on fetch failures. The token was never judged, so a
    // 401 here would log out a perfectly valid session for a network blip.
    cacheUnavailable(token);
    return { status: 'unavailable' };
  }
  if (result.error) {
    if (isTransientAuthError(result.error)) {
      cacheUnavailable(token);
      return { status: 'unavailable' };
    }
    return { status: 'invalid' };
  }
  if (!result.data.user) return { status: 'invalid' };

  const expiry = jwtExpiry(token);
  const verified: AuthUser = {
    id: result.data.user.id,
    email: result.data.user.email ?? null,
    token,
  };
  verifyCache.set(token, {
    kind: 'ok',
    user: verified,
    expiresAt: Math.min(expiry ?? Date.now() + VERIFY_TTL_MS, Date.now() + VERIFY_TTL_MS),
  });
  capMap(verifyCache, MAX_VERIFY_ENTRIES);
  return { status: 'ok', user: verified };
}

/**
 * Resolves the identity of an API request.
 *
 * Supabase mode (SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY set): the request must send
 * a `Authorization: Bearer <access token>` header, verified against the Auth
 * server. Returns the account or a 401 Response to short-circuit.
 *
 * Legacy mode (no Supabase): the optional OPENMINUTES_TOKEN shared secret is
 * checked as before; when it is empty any caller passes as guest/system.
 */
export async function authenticate(request: Request): Promise<AuthUser | Response> {
  if (supabase) {
    const header = request.headers.get('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      return apiError(401, 'auth_required', 'Please sign in to continue.');
    }
    const result = await verifySupabaseUser(token);
    if (result.status === 'unavailable') {
      // The Auth server could not be reached, so the token was never judged.
      // 401 here would make the client log out a valid session; 503 lets it
      // retry the request instead.
      return apiError(503, 'auth_unavailable', 'Could not verify your session right now.');
    }
    if (result.status === 'invalid') {
      return apiError(401, 'auth_invalid', 'Your session is invalid or expired.');
    }
    // Record the account's access token so Supabase-mode jobs writes (owner
    // routes and the background transcription run) keep the RLS identity.
    if (result.user.id) rememberOwnerToken(result.user.id, result.user.token ?? token);
    return result.user;
  }

  const provided = request.headers.get('x-openminutes-token');
  if (config.security.token) {
    if (!provided) {
      return apiError(401, 'auth_required', 'This server requires a sign-in token to continue.');
    }
    if (!secureEquals(provided, config.security.token)) {
      return apiError(401, 'auth_invalid', 'The access token was rejected.');
    }
  }
  return SYSTEM_USER;
}

/**
 * Authenticates a request and applies a rate limit in one step for
 * account-gated routes. Returns the identity on success, or an error Response
 * (401/429) to short-circuit the handler.
 */
export async function authorize(
  request: Request,
  limits: RateLimitOptions,
): Promise<AuthUser | Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const limited = enforceRateLimit(userRateLimitKey(auth.id, request), limits);
  if (limited) return limited;
  return auth;
}

/**
 * Like `authenticate`, but never rejects: returns the identity when the request
 * carries a valid session, or null when it doesn't (or when auth is off).
 * Used where authentication is optional (e.g. allowing the owner to edit a
 * password-protected share without retyping the password).
 */
export function tryAuthenticate(request: Request): Promise<AuthUser | null> {
  return authenticate(request).then((result) => (result instanceof Response ? null : result));
}
