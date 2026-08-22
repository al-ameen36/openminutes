import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getJob, setShareEditors } from './api';

const session = vi.hoisted(() => ({
  ensureFreshAccessToken: vi.fn(),
  getAccessToken: vi.fn(),
  getAuthState: vi.fn(),
  getSupabaseHttp: vi.fn(),
  handleUnauthorizedRequest: vi.fn(),
  refreshAccessToken: vi.fn(),
}));

vi.mock('~/client/auth/session', () => session);

const fetchMock = vi.fn<typeof fetch>();

describe('api auth recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    session.getAccessToken.mockReturnValue('token-1');
    session.ensureFreshAccessToken.mockResolvedValue('token-1');
  });

  it('sends the current access token on a success', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: 'job-1' }));

    await getJob('job-1');

    const init = fetchMock.mock.calls[0]?.[1] ?? {};
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-1');
    expect(session.refreshAccessToken).not.toHaveBeenCalled();
  });

  it('refreshes and retries once when the token was rejected', async () => {
    session.refreshAccessToken.mockImplementation(async () => {
      session.getAccessToken.mockReturnValue('token-2');
      return 'token-2';
    });
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'auth_invalid', message: 'expired' } }), {
          status: 401,
        }),
      )
      .mockResolvedValueOnce(Response.json({ id: 'job-1' }));

    const result = await getJob('job-1');

    expect(session.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(session.handleUnauthorizedRequest).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryInit = fetchMock.mock.calls[1]?.[1] ?? {};
    expect(new Headers(retryInit.headers).get('Authorization')).toBe('Bearer token-2');
    expect(result.id).toBe('job-1');
  });

  it('clears the session only when the refresh itself is rejected', async () => {
    session.refreshAccessToken.mockResolvedValue(null);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'auth_invalid', message: 'expired' } }), {
        status: 401,
      }),
    );

    await expect(getJob('job-1')).rejects.toMatchObject({ code: 'auth_invalid' });
    expect(session.handleUnauthorizedRequest).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats 503 auth_unavailable as a retryable error, not a logout', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'auth_unavailable', message: 'sick' } }), {
        status: 503,
      }),
    );

    await expect(getJob('job-1')).rejects.toMatchObject({ code: 'auth_unavailable' });
    expect(session.refreshAccessToken).not.toHaveBeenCalled();
    expect(session.handleUnauthorizedRequest).not.toHaveBeenCalled();
  });

  it('keeps the server-provided message when one is present', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'not_found', message: 'Gone.' } }), {
        status: 404,
      }),
    );

    await expect(getJob('job-1')).rejects.toMatchObject({
      code: 'not_found',
      message: 'Gone.',
    });
  });

  it('replaces a bare 5xx with a friendly message, never the status code', async () => {
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));

    const err = await getJob('job-1').catch((e: Error) => e);
    expect(err).toMatchObject({ code: 'request_failed' });
    expect((err as Error).message).toBe(
      'Something went wrong on our end. Please try again in a moment.',
    );
    expect((err as Error).message).not.toContain('500');
  });

  it('explains a rate-limit response instead of echoing the status', async () => {
    fetchMock.mockResolvedValueOnce(new Response('slow down', { status: 429 }));

    const err = await getJob('job-1').catch((e: Error) => e);
    expect((err as Error).message).toBe(
      'Too many requests from this connection. Wait a moment and try again.',
    );
  });
});

describe('setShareEditors wire contract', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    session.getAccessToken.mockReturnValue('token-1');
    session.ensureFreshAccessToken.mockResolvedValue('token-1');
  });

  it('PUTs the full list under the editors key the server reads', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ editors: ['ada@example.test'] }));

    const result = await setShareEditors('job-1', ['ada@example.test']);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/jobs/job-1/share/editors');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ editors: ['ada@example.test'] });
    const headers = new Headers(init.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Authorization')).toBe('Bearer token-1');
    expect(result).toEqual({ editors: ['ada@example.test'] });
  });

  it('surfaces the server code when the save is rejected', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { code: 'too_many_editors', message: 'Too many editors.' } }),
        { status: 400 },
      ),
    );

    await expect(setShareEditors('job-1', [])).rejects.toMatchObject({
      code: 'too_many_editors',
    });
  });
});
