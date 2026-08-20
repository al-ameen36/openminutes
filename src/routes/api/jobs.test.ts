import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authenticate = vi.hoisted(() => vi.fn());
const authorize = vi.hoisted(() => vi.fn());
const getJobForUser = vi.hoisted(() => vi.fn());
const deleteJob = vi.hoisted(() => vi.fn());
const toPublicJob = vi.hoisted(() => vi.fn((job: unknown) => job));
const generateTemplateMinutes = vi.hoisted(() => vi.fn());
const patchJob = vi.hoisted(() => vi.fn());
const setShareConfig = vi.hoisted(() => vi.fn());
const assertCredits = vi.hoisted(() => vi.fn());
const retryJob = vi.hoisted(() => vi.fn());
const upsertOwnedJob = vi.hoisted(() => vi.fn());

const config = vi.hoisted(() => ({
  rateLimit: { retry: { limit: 10, windowMs: 60000 } },
}));

vi.mock('~/server/auth', () => ({ authenticate, authorize }));
vi.mock('~/server/jobs', () => ({
  getJobForUser,
  deleteJob,
  toPublicJob,
  setShareConfig,
  retryJob,
}));
vi.mock('~/server/jobActions', () => ({ generateTemplateMinutes, patchJob }));
vi.mock('~/server/billing', () => ({ assertCredits }));
vi.mock('~/server/supabaseStore', () => ({ upsertOwnedJob }));
vi.mock('~/server/config', () => ({ config, supabaseMode: false }));

import { Route as JobRoute } from './jobs/$jobId';
import { Route as RetryRoute } from './jobs/$jobId/retry';
import { Route as ShareRoute } from './jobs/$jobId/share';

const JOB = {
  id: 'job-1',
  ownerId: 'user-1',
  title: 'Weekly sync',
  status: 'completed',
  speakerNames: {},
  transcript: {
    id: 'job-1',
    language: 'en',
    durationMs: 1000,
    source: 'mock',
    createdAt: '2026-01-01T00:00:00.000Z',
    segments: [],
  },
  originalTranscript: null,
  transcriptEdits: [],
  notes: [],
  structuredMinutes: null,
  structuredMinutesStale: false,
  shareToken: null,
  sharePasswordHash: null,
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  audios: [],
};

const USER = { id: 'user-1', email: 'ada@example.test', token: null };

type HandlerCtx = { params?: Record<string, string>; request: Request };

type RouteLike = { options: { server?: { handlers?: unknown } } };

function routeHandlers(route: RouteLike): Record<string, (input: HandlerCtx) => Promise<Response>> {
  return (route.options.server?.handlers ?? {}) as Record<
    string,
    (input: HandlerCtx) => Promise<Response>
  >;
}

function handler(name: 'GET' | 'POST' | 'PATCH' | 'DELETE') {
  return routeHandlers(JobRoute)[name];
}

beforeEach(() => {
  vi.resetAllMocks();
  authenticate.mockResolvedValue(USER);
  authorize.mockResolvedValue(USER);
  getJobForUser.mockResolvedValue({ ...JOB });
  assertCredits.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/jobs/$jobId', () => {
  it('returns the job to its owner', async () => {
    const res = await handler('GET')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1'),
    });

    expect(res.status).toBe(200);
    expect(getJobForUser).toHaveBeenCalledWith('job-1', 'user-1');
    expect(toPublicJob).toHaveBeenCalled();
  });

  it("returns 404 for another account's job (no leak)", async () => {
    getJobForUser.mockResolvedValue(null);

    const res = await handler('GET')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1'),
    });

    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('not_found');
  });

  it('short-circuits when unauthenticated', async () => {
    authenticate.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'auth_required' } }), { status: 401 }),
    );

    const res = await handler('GET')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1'),
    });

    expect(res.status).toBe(401);
    expect(getJobForUser).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/jobs/$jobId', () => {
  it("deletes the owner's job", async () => {
    deleteJob.mockResolvedValue(true);

    const res = await handler('DELETE')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', { method: 'DELETE' }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteJob).toHaveBeenCalledWith('job-1');
  });

  it('returns 404 when the job belongs to someone else', async () => {
    getJobForUser.mockResolvedValue(null);

    const res = await handler('DELETE')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', { method: 'DELETE' }),
    });

    expect(res.status).toBe(404);
    expect(deleteJob).not.toHaveBeenCalled();
  });

  it('returns 404 when the delete failed', async () => {
    deleteJob.mockResolvedValue(false);

    const res = await handler('DELETE')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', { method: 'DELETE' }),
    });

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/jobs/$jobId', () => {
  it('applies a valid patch from the owner', async () => {
    patchJob.mockReturnValue({ ok: true, value: { ...JOB, title: 'Renamed' } });

    const res = await handler('PATCH')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Renamed' }),
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: 'Renamed' });
    expect(patchJob).toHaveBeenCalledWith(
      expect.anything(),
      { title: 'Renamed' },
      'ada@example.test',
    );
  });

  it('rejects an unreadable body', async () => {
    const res = await handler('PATCH')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: 'not-json',
      }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_body');
  });
});

describe('POST /api/jobs/$jobId (generate template minutes)', () => {
  it('generates minutes for a completed job', async () => {
    generateTemplateMinutes.mockReturnValue({
      ok: true,
      value: { template: 'formal', content: '# Minutes', model: 'gpt' },
    });

    const res = await handler('POST')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template: 'formal' }),
      }),
    });

    expect(res.status).toBe(200);
    expect(generateTemplateMinutes).toHaveBeenCalledWith(expect.anything(), 'formal');
  });

  it('returns 409 when the job has not been transcribed', async () => {
    getJobForUser.mockResolvedValue({ ...JOB, status: 'queued', transcript: null });

    const res = await handler('POST')({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template: 'formal' }),
      }),
    });

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('not_transcribed');
  });
});

describe('POST /api/jobs/$jobId/retry', () => {
  it('asserts credits and starts a retry', async () => {
    retryJob.mockResolvedValue(true);

    const res = await routeHandlers(RetryRoute).POST({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1/retry', { method: 'POST' }),
    });

    expect(res.status).toBe(200);
    expect(assertCredits).toHaveBeenCalledWith('user-1', 1);
    expect(retryJob).toHaveBeenCalledWith('job-1');
  });

  it('rejects with 402 when the account has no credits', async () => {
    assertCredits.mockResolvedValue(
      Response.json({ error: { code: 'out_of_credits' } }, { status: 402 }),
    );

    const res = await routeHandlers(RetryRoute).POST({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1/retry', { method: 'POST' }),
    });

    expect(res.status).toBe(402);
    expect(retryJob).not.toHaveBeenCalled();
  });

  it('returns 409 when the job is not retryable', async () => {
    retryJob.mockResolvedValue(false);

    const res = await routeHandlers(RetryRoute).POST({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1/retry', { method: 'POST' }),
    });

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('not_retryable');
  });
});

describe('POST /api/jobs/$jobId/share', () => {
  it('enables sharing with a password', async () => {
    setShareConfig.mockReturnValue({
      shareToken: 'share-tok',
      job: { ...JOB, shareToken: 'share-tok', sharePasswordHash: 'hash' },
    });

    const res = await routeHandlers(ShareRoute).POST({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, password: 's3cret' }),
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shareToken).toBe('share-tok');
    expect(body.shareEnabled).toBe(true);
    expect(setShareConfig).toHaveBeenCalledWith('job-1', { enabled: true, password: 's3cret' });
  });

  it('rejects an empty share password', async () => {
    const res = await routeHandlers(ShareRoute).POST({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, password: '   ' }),
      }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_body');
    expect(setShareConfig).not.toHaveBeenCalled();
  });

  it('rejects a non-string share password', async () => {
    const res = await routeHandlers(ShareRoute).POST({
      params: { jobId: 'job-1' },
      request: new Request('http://openminutes.test/api/jobs/job-1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, password: 42 }),
      }),
    });

    expect(res.status).toBe(400);
  });

  it('returns 404 for a job that does not exist', async () => {
    getJobForUser.mockResolvedValue(null);

    const res = await routeHandlers(ShareRoute).POST({
      params: { jobId: 'nope' },
      request: new Request('http://openminutes.test/api/jobs/nope/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      }),
    });

    expect(res.status).toBe(404);
    expect(setShareConfig).not.toHaveBeenCalled();
  });
});
