import { afterEach, describe, expect, it, vi } from 'vitest';

import { transientFetch } from './transientFetch';

function networkError(code?: string): TypeError {
  const err = new TypeError('fetch failed');
  Object.defineProperty(err, 'cause', { value: code ? { code } : {} });
  return err;
}

function stubFetch(mock: ReturnType<typeof vi.fn<typeof fetch>>): void {
  vi.stubGlobal('fetch', mock);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('transientFetch', () => {
  it('retries transient network errors and returns the eventual response', async () => {
    const ok = new Response('ok');
    const base = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(networkError('ECONNREFUSED'))
      .mockRejectedValueOnce(networkError('ECONNRESET'))
      .mockResolvedValueOnce(ok);
    stubFetch(base);
    const res = await transientFetch('https://example.com');
    expect(res).toBe(ok);
    expect(base).toHaveBeenCalledTimes(3);
  });

  it('gives up after the retry budget and rethrows', { timeout: 15_000 }, async () => {
    const base = vi.fn<typeof fetch>().mockRejectedValue(networkError('ENETUNREACH'));
    stubFetch(base);
    await expect(transientFetch('https://example.com')).rejects.toThrow('fetch failed');
    expect(base).toHaveBeenCalledTimes(6);
  });

  it('does not retry when a response was returned, even a 500', async () => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(new Response('boom', { status: 500 }));
    stubFetch(base);
    const res = await transientFetch('https://example.com');
    expect(res.status).toBe(500);
    expect(base).toHaveBeenCalledTimes(1);
  });

  it('does not retry a deliberate abort', async () => {
    const base = vi.fn<typeof fetch>().mockRejectedValueOnce(networkError('AbortError'));
    stubFetch(base);
    await expect(transientFetch('https://example.com')).rejects.toThrow('fetch failed');
    expect(base).toHaveBeenCalledTimes(1);
  });

  it('does not retry non-network errors', async () => {
    const base = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error('boom'));
    stubFetch(base);
    await expect(transientFetch('https://example.com')).rejects.toThrow('boom');
    expect(base).toHaveBeenCalledTimes(1);
  });
});
