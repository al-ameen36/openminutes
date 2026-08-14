/**
 * Minimal sliding-window rate limiter held in process memory.
 *
 * Limits are keyed on identity: the signed-in user id when present, otherwise
 * the client IP. Because the buckets live in a single process, the limit is a
 * per-instance cap — good for protecting paid external calls (Speechmatics,
 * OpenAI) against accidental or malicious bursts on a self-hosted server, not
 * an absolute ceiling across a fleet of instances.
 */

type Bucket = { count: number; windowStart: number };

const buckets = new Map<string, Bucket>();

/** Beyond this many keys the oldest entry is evicted (defensive ceiling). */
const MAX_BUCKETS = 10_000;

export type RateLimitOptions = {
  /** Max requests per identity per window; 0 disables the limiter. */
  limit: number;
  windowMs: number;
};

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSec: number };

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
  now: number = Date.now(),
): RateLimitResult {
  const { limit, windowMs } = options;
  const bucket = buckets.get(key);
  if (!bucket || bucket.windowStart + windowMs <= now) {
    buckets.set(key, { count: 1, windowStart: now });
    if (buckets.size > MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest !== undefined) buckets.delete(oldest);
    }
    return { allowed: true };
  }
  if (bucket.count < limit) {
    bucket.count += 1;
    return { allowed: true };
  }
  return {
    allowed: false,
    retryAfterSec: Math.ceil((bucket.windowStart + windowMs - now) / 1000),
  };
}

/** The key for an authenticated (or guest) request: user id, else client IP. */
export function userRateLimitKey(authId: string | null, request: Request): string {
  return authId ? `user:${authId}` : `ip:${clientIp(request)}`;
}

/** Key for share verification: tied to the share token and the caller's IP. */
export function shareRateLimitKey(token: string, request: Request): string {
  return `share:${token}:${clientIp(request)}`;
}

/**
 * Enforces a rate limit, returning a 429 Response when the caller is over the
 * cap, or null to let the request proceed. A limit of 0 disables the limiter.
 */
export function enforceRateLimit(
  request: Request,
  key: string,
  options: RateLimitOptions,
): Response | null {
  if (options.limit <= 0) return null;
  const result = checkRateLimit(key, options);
  if (result.allowed) return null;
  return Response.json(
    {
      error: {
        code: 'rate_limited',
        message: `Too many requests. Try again in ${result.retryAfterSec} second${
          result.retryAfterSec === 1 ? '' : 's'
        }.`,
      },
    },
    {
      status: 429,
      headers: { 'Retry-After': String(result.retryAfterSec) },
    },
  );
}

/**
 * Best-effort client address from the proxy headers, for the guest key. The
 * header is trusted as-is: on Vercel or behind a proxy the platform sets it,
 * and signed-in requests are keyed on the user id anyway. Only a server
 * exposed directly (no proxy) in guest mode could have its IP buckets spoofed.
 */
function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip') || 'unknown';
}
