import { describe, expect, it } from 'vitest';

import { checkRateLimit, enforceRateLimit, shareRateLimitKey, userRateLimitKey } from './rateLimit';

const options = { limit: 2, windowMs: 60_000 };

describe('checkRateLimit', () => {
  it('allows requests up to the limit within a window', () => {
    expect(checkRateLimit('k', options, 0)).toEqual({ allowed: true });
    expect(checkRateLimit('k', options, 1_000)).toEqual({ allowed: true });
  });

  it('rejects once the limit is exceeded', () => {
    checkRateLimit('k', options, 0);
    checkRateLimit('k', options, 1_000);
    expect(checkRateLimit('k', options, 2_000)).toEqual({ allowed: false, retryAfterSec: 58 });
  });

  it('resets the count when the window expires', () => {
    checkRateLimit('k', options, 0);
    checkRateLimit('k', options, 1_000);
    expect(checkRateLimit('k', options, 2_000).allowed).toBe(false);
    expect(checkRateLimit('k', options, 60_001)).toEqual({ allowed: true });
  });

  it('keeps distinct buckets per key', () => {
    checkRateLimit('a', options, 0);
    checkRateLimit('a', options, 1_000);
    checkRateLimit('a', options, 2_000);
    expect(checkRateLimit('b', options, 2_000)).toEqual({ allowed: true });
  });
});

describe('enforceRateLimit', () => {
  it('returns null while under the cap', () => {
    expect(
      enforceRateLimit(new Request('https://x.test'), 'user:under', { ...options, limit: 5 }),
    ).toBeNull();
  });

  it('returns a 429 with Retry-After when capped', async () => {
    const req = new Request('https://x.test');
    enforceRateLimit(req, 'user:capped', { ...options, limit: 1 });
    const response = enforceRateLimit(req, 'user:capped', { ...options, limit: 1 });
    expect(response?.status).toBe(429);
    expect(response?.headers.get('retry-after')).toBeTruthy();
    const body = await response!.json();
    expect(body.error.code).toBe('rate_limited');
  });

  it('passes everything through when the limit is 0', () => {
    const req = new Request('https://x.test');
    expect(enforceRateLimit(req, 'user:disabled', { ...options, limit: 0 })).toBeNull();
  });
});

describe('keys', () => {
  it('uses the user id when signed in', () => {
    expect(userRateLimitKey('abc', new Request('https://x.test'))).toBe('user:abc');
  });

  it('falls back to the forwarded client IP for guests', () => {
    const req = new Request('https://x.test', {
      headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
    });
    expect(userRateLimitKey(null, req)).toBe('ip:203.0.113.9');
  });

  it('ties share endpoints (verify and structured minutes) to the token and caller IP', () => {
    const req = new Request('https://x.test', { headers: { 'x-real-ip': '203.0.113.9' } });
    expect(shareRateLimitKey('tok', req)).toBe('share:tok:203.0.113.9');
  });
});
