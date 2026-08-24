import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TempKeyError, mintTempKey } from './tempKeys';

const { mintFetch, mockConfig } = vi.hoisted(() => ({
  mintFetch: vi.fn(),
  mockConfig: {
    speechmatics: {
      mpBaseUrl: 'https://mp.example.test',
      apiKey: 'test-key',
      rtTempKeyTtlSec: 3600,
    },
  },
}));

vi.mock('../config', () => ({ config: mockConfig }));

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('mintTempKey', () => {
  beforeEach(() => {
    mintFetch.mockReset();
    vi.stubGlobal('fetch', mintFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts to the documented management-plane endpoint with type=rt', async () => {
    mintFetch.mockResolvedValueOnce(jsonResponse(200, { key_value: 'jwt-1' }));

    await expect(mintTempKey()).resolves.toBe('jwt-1');
    const [url, init] = mintFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://mp.example.test/v1/api_keys?type=rt');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ ttl: 3600 });
  });

  it('retries once after a transient network failure and then succeeds', async () => {
    mintFetch
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse(200, { key_value: 'jwt-2' }));

    await expect(mintTempKey()).resolves.toBe('jwt-2');
    expect(mintFetch).toHaveBeenCalledTimes(2);
  });

  it('fails fast on non-retryable client errors without a second attempt', async () => {
    mintFetch.mockResolvedValueOnce(jsonResponse(401, { error: 'Unauthorized' }));

    await expect(mintTempKey()).rejects.toMatchObject({
      code: 'provider_error',
      httpStatus: 502,
      message: expect.stringContaining('HTTP 401'),
    });
    expect(mintFetch).toHaveBeenCalledTimes(1);
  });

  it('surfaces the provider reason from the response body', async () => {
    mintFetch.mockResolvedValueOnce(jsonResponse(403, { detail: 'key not allowed' }));

    await expect(mintTempKey()).rejects.toMatchObject({
      message: expect.stringContaining('key not allowed'),
    });
  });

  it('exhausting retries on provider 5xx yields a provider_error with the last status', async () => {
    mintFetch.mockResolvedValue(jsonResponse(500, { error: 'boom' }));

    await expect(mintTempKey()).rejects.toMatchObject({
      code: 'provider_error',
      httpStatus: 502,
      message: expect.stringContaining('HTTP 500'),
    });
    expect(mintFetch).toHaveBeenCalledTimes(2);
  });

  it('maps a missing key_value in a 200 response to provider_error', async () => {
    mintFetch.mockResolvedValueOnce(jsonResponse(200, { unexpected: true }));

    await expect(mintTempKey()).rejects.toMatchObject({
      code: 'provider_error',
      message: 'Invalid response from transcription provider.',
    });
  });

  it('wraps exhausted network failures in a network_error with the cause chain', async () => {
    const timeout = new Error('The operation was aborted due to timeout');
    (timeout as Error & { cause?: Error }).cause = new Error('UND_ERR_CONNECT_TIMEOUT');
    mintFetch.mockRejectedValue(timeout);

    const err = await mintTempKey().catch((e) => e);
    expect(err).toBeInstanceOf(TempKeyError);
    expect(err.code).toBe('network_error');
    expect(err.httpStatus).toBe(500);
    expect(err.message).toContain('UND_ERR_CONNECT_TIMEOUT');
    expect(mintFetch).toHaveBeenCalledTimes(2);
  });
});
