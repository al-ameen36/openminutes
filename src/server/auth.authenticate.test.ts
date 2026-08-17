import { beforeEach, describe, expect, it, vi } from 'vitest';

const getUser = vi.hoisted(() => vi.fn());

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { getUser } }),
}));

vi.mock('./config', () => ({
  config: {
    supabase: { enabled: true, url: 'https://proj.supabase.co', publishableKey: 'pk' },
    security: { token: '' },
  },
}));

vi.mock('./supabaseStore', () => ({ rememberOwnerToken: vi.fn() }));

vi.mock('./rateLimit', () => ({ enforceRateLimit: () => null, userRateLimitKey: () => 'k' }));

vi.mock('./capMap', () => ({ capMap: () => {} }));

import type { AuthUser } from './auth';

const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIiwiaWF0IjoxNzEwMDAwMDAwLCJleHAiOjk5OTk5OTk5OTl9.xxx';

function requestWith(token: string | null): Request {
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return new Request('http://localhost/api/x', { headers });
}

describe('authenticate (Supabase mode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  async function run(token: string | null) {
    const { authenticate } = await import('./auth');
    return authenticate(requestWith(token));
  }

  it('returns 401 auth_required when no token is sent', async () => {
    const result = await run(null);
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(401);
    const body = await (result as Response).json();
    expect(body.error.code).toBe('auth_required');
    expect(body.error.message).not.toContain('header');
  });

  it('returns the account when the Auth server approves the token', async () => {
    getUser.mockResolvedValueOnce({
      data: { user: { id: 'user-1', email: 'a@b.c' } },
      error: null,
    });
    const result = await run(jwt);
    expect(result).not.toBeInstanceOf(Response);
    expect((result as AuthUser).id).toBe('user-1');
    expect((result as AuthUser).email).toBe('a@b.c');
  });

  it('returns 503 auth_unavailable on a transient Auth-server failure, never 401', async () => {
    getUser.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthRetryableFetchError', status: 0 },
    });
    const result = await run(jwt);
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(503);
    const body = await (result as Response).json();
    expect(body.error.code).toBe('auth_unavailable');
  });

  it('returns 401 auth_invalid only when the Auth server rejects the token', async () => {
    getUser.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthInvalidJwtError', status: 401 },
    });
    const result = await run(jwt);
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(401);
    const body = await (result as Response).json();
    expect(body.error.code).toBe('auth_invalid');
  });

  it('caches a verified token so repeat calls do not re-hit the Auth server', async () => {
    getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'a@b.c' } },
      error: null,
    });
    const { authenticate } = await import('./auth');
    const first = await authenticate(requestWith(jwt));
    const second = await authenticate(requestWith(jwt));
    expect(first).not.toBeInstanceOf(Response);
    expect(second).not.toBeInstanceOf(Response);
    expect(getUser).toHaveBeenCalledTimes(1);
  });
});
