import { createHash, timingSafeEqual } from 'node:crypto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { config } from './config';
import { rememberOwnerToken } from './supabaseStore';
import { apiError } from './http';
import { enforceRateLimit, type RateLimitOptions } from './rateLimit';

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
    })
  : null;

// Throttle verification: the same token hitting many API calls shouldn't hit
// the Auth server once a call. Cache is keyed on the token and short-lived.
const MAX_VERIFY_ENTRIES = 200;
const VERIFY_TTL_MS = 60 * 1000;
const verifyCache = new Map<string, { user: AuthUser; expiresAt: number }>();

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

const SYSTEM_USER: AuthUser = { id: null, email: null, token: null };

async function verifySupabaseUser(token: string): Promise<AuthUser | null> {
  const cached = verifyCache.get(token);
  if (cached && cached.expiresAt > Date.now()) return cached.user;
  if (!supabase) return null;

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;

  const expiry = jwtExpiry(token);
  const expiresAt = expiry ?? Date.now() + VERIFY_TTL_MS;
  const verified: AuthUser = {
    id: data.user.id,
    email: data.user.email ?? null,
    token,
  };
  verifyCache.set(token, {
    user: verified,
    expiresAt: Math.min(expiresAt, Date.now() + VERIFY_TTL_MS),
  });
  if (verifyCache.size > MAX_VERIFY_ENTRIES) {
    const oldest = verifyCache.keys().next().value;
    if (oldest !== undefined) verifyCache.delete(oldest);
  }
  return verified;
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
    const user = await verifySupabaseUser(token);
    if (!user) {
      return apiError(401, 'auth_invalid', 'Your session is invalid or expired.');
    }
    // Record the account's access token so Supabase-mode jobs writes (owner
    // routes and the background transcription run) keep the RLS identity.
    if (user.id) rememberOwnerToken(user.id, user.token ?? token);
    return user;
  }

  const provided = request.headers.get('x-openminutes-token');
  if (config.security.token) {
    if (!provided) {
      return apiError(
        401,
        'auth_required',
        'This server requires an access token. Send it in the x-openminutes-token header.',
      );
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
  keyFor: (ownerId: string | null) => string,
): Promise<AuthUser | Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const limited = enforceRateLimit(request, keyFor(auth.id), limits);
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
