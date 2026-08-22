import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getJobByShareToken = vi.hoisted(() => vi.fn());
const toPublicJob = vi.hoisted(() => vi.fn((job: unknown) => job));
const generateTemplateMinutes = vi.hoisted(() => vi.fn());
const patchJob = vi.hoisted(() => vi.fn());
const validatePatch = vi.hoisted(() => vi.fn());
const requireShareWrite = vi.hoisted(() => vi.fn());
const sharedViewAccessOk = vi.hoisted(() => vi.fn());
const tryAuthenticate = vi.hoisted(() => vi.fn());
const writeSharedJob = vi.hoisted(() => vi.fn());
const sharedJobFromRpc = vi.hoisted(() => vi.fn());
const isShareEditor = vi.hoisted(() => vi.fn());
const enforceRateLimit = vi.hoisted(() => vi.fn<() => Response | null>(() => null));
const shareRateLimitKey = vi.hoisted(() => vi.fn((token: string) => `share:${token}:ip`));
const getShareOwner = vi.hoisted(() => vi.fn());
const runStructuredMinutes = vi.hoisted(() => vi.fn());

const config = vi.hoisted(() => ({
  supabaseMode: false,
  rateLimit: {
    shareVerify: { limit: 30, windowMs: 60000 },
    shareStructuredMinutes: { limit: 30, windowMs: 60000 },
  },
  flutterwave: { enabled: false },
}));

vi.mock('~/server/jobs', () => ({
  getJobByShareToken,
  toPublicJob,
  getJobForUser: vi.fn(),
}));
vi.mock('~/server/jobActions', () => ({
  generateTemplateMinutes,
  patchJob,
  validatePatch,
  runStructuredMinutes,
}));
vi.mock('~/server/share', () => ({
  requireShareWrite,
  sharedViewAccessOk,
}));
vi.mock('~/server/auth', () => ({
  tryAuthenticate,
  authenticate: vi.fn(),
}));
vi.mock('~/server/supabaseStore', () => ({
  writeSharedJob,
  sharedJobFromRpc,
  isShareEditor,
}));
vi.mock('~/server/rateLimit', () => ({ enforceRateLimit, shareRateLimitKey }));
vi.mock('~/server/billing', () => ({ getShareOwner }));
vi.mock('~/server/config', () => ({
  config,
  // Getter so tests can flip the mode without re-importing the route.
  get supabaseMode() {
    return config.supabaseMode;
  },
}));

import { Route } from './share/$token';

const JOB = {
  id: 'job-1',
  title: 'Weekly sync',
  status: 'completed',
  speakerNames: {},
  transcript: null,
  originalTranscript: null,
  transcriptEdits: [],
  notes: [],
  structuredMinutes: null,
  structuredMinutesStale: false,
  shareToken: 'tok',
  sharePasswordHash: null,
  ownerId: null,
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  audios: [],
};

function req(url = 'http://openminutes.test/api/share/tok', init: RequestInit = {}): Request {
  return new Request(url, init);
}

beforeEach(() => {
  vi.resetAllMocks();
  getJobByShareToken.mockResolvedValue({ ...JOB });
  sharedViewAccessOk.mockResolvedValue(true);
  requireShareWrite.mockResolvedValue({ id: null, email: null, token: null });
  enforceRateLimit.mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  config.supabaseMode = false;
});

type HandlerCtx = { params?: Record<string, string>; request: Request };

type RouteLike = { options: { server?: { handlers?: unknown } } };

function routeHandlers(route: RouteLike): Record<string, (input: HandlerCtx) => Promise<Response>> {
  return (route.options.server?.handlers ?? {}) as Record<
    string,
    (input: HandlerCtx) => Promise<Response>
  >;
}

describe('GET /api/share/$token', () => {
  it('returns the public job for an unlocked link', async () => {
    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(200);
    expect((await res.json()).requiresPassword).toBe(false);
    expect(toPublicJob).toHaveBeenCalledWith(expect.anything(), { hideEditorEmails: true });
  });

  it('hides the job when the password is wrong and consumes the verify limiter', async () => {
    getJobByShareToken.mockResolvedValue({ ...JOB, sharePasswordHash: 'hash' });
    sharedViewAccessOk.mockResolvedValue(false);

    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.job).toBeNull();
    expect(body.requiresPassword).toBe(true);
    expect(enforceRateLimit).toHaveBeenCalled();
  });

  it('returns 429 when password guesses are rate-limited', async () => {
    getJobByShareToken.mockResolvedValue({ ...JOB, sharePasswordHash: 'hash' });
    sharedViewAccessOk.mockResolvedValue(false);
    enforceRateLimit.mockReturnValue(
      Response.json({ error: { code: 'rate_limited' } }, { status: 429 }),
    );

    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(429);
  });

  it('returns 404 for an unknown token', async () => {
    getJobByShareToken.mockResolvedValue(null);

    const res = await routeHandlers(Route).GET({ params: { token: 'nope' }, request: req() });

    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('share_not_found');
  });
});

describe('POST /api/share/$token/verify', () => {
  it('accepts the correct password', async () => {
    const { Route: VerifyRoute } = await import('./share/$token/verify');
    getJobByShareToken.mockResolvedValue({ ...JOB, sharePasswordHash: 'hash' });
    sharedViewAccessOk.mockResolvedValue(true);

    const res = await routeHandlers(VerifyRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 's3cret' }),
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('rejects the wrong password with 403', async () => {
    const { Route: VerifyRoute } = await import('./share/$token/verify');
    getJobByShareToken.mockResolvedValue({ ...JOB, sharePasswordHash: 'hash' });
    sharedViewAccessOk.mockResolvedValue(false);

    const res = await routeHandlers(VerifyRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' }),
      }),
    });

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('share_password_invalid');
  });

  it('accepts any password for an unlocked link', async () => {
    const { Route: VerifyRoute } = await import('./share/$token/verify');
    getJobByShareToken.mockResolvedValue({ ...JOB, sharePasswordHash: null });

    const res = await routeHandlers(VerifyRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '' }),
      }),
    });

    expect(res.status).toBe(200);
    expect(sharedViewAccessOk).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown token', async () => {
    const { Route: VerifyRoute } = await import('./share/$token/verify');
    getJobByShareToken.mockResolvedValue(null);

    const res = await routeHandlers(VerifyRoute).POST({
      params: { token: 'nope' },
      request: req('http://openminutes.test/api/share/tok/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'x' }),
      }),
    });

    expect(res.status).toBe(404);
  });
});

describe('POST /api/share/$token/structured-minutes', () => {
  it('returns persisted minutes without charging when not regenerating', async () => {
    const { Route: SmRoute } = await import('./share/$token/structured-minutes');
    const minutes = { title: 'Weekly sync', actionItems: [] };
    getJobByShareToken.mockResolvedValue({ ...JOB, structuredMinutes: minutes });

    const res = await routeHandlers(SmRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/structured-minutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(minutes);
    expect(runStructuredMinutes).not.toHaveBeenCalled();
  });

  it('runs a fresh generation when regenerating or no minutes exist', async () => {
    const { Route: SmRoute } = await import('./share/$token/structured-minutes');
    runStructuredMinutes.mockResolvedValue(
      Response.json({ title: 'fresh', actionItems: [] }, { status: 200 }),
    );

    const res = await routeHandlers(SmRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/structured-minutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerate: true }),
      }),
    });

    expect(res.status).toBe(200);
    expect(runStructuredMinutes).toHaveBeenCalledWith(
      expect.objectContaining({ regenerate: true, payerId: '' }),
    );
  });

  it('gates a write on the share password before running the LLM', async () => {
    const { Route: SmRoute } = await import('./share/$token/structured-minutes');
    requireShareWrite.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'share_password_required' } }), {
        status: 401,
      }),
    );

    const res = await routeHandlers(SmRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/structured-minutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    });

    expect(res.status).toBe(401);
    expect(runStructuredMinutes).not.toHaveBeenCalled();
  });

  it('fails when the workspace owner cannot be resolved in billing mode', async () => {
    const { Route: SmRoute } = await import('./share/$token/structured-minutes');
    config.flutterwave.enabled = true;
    getShareOwner.mockResolvedValue(null);

    const res = await routeHandlers(SmRoute).POST({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok/structured-minutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerate: true }),
      }),
    });

    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe('share_owner_missing');
  });
});

describe('PATCH /api/share/$token (local mode)', () => {
  it('rejects a write when the share gate denies', async () => {
    requireShareWrite.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'share_password_required' } }), {
        status: 401,
      }),
    );

    const res = await routeHandlers(Route).PATCH({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Renamed' }),
      }),
    });

    expect(res.status).toBe(401);
    expect(patchJob).not.toHaveBeenCalled();
  });

  it('applies a valid patch when the gate allows', async () => {
    patchJob.mockReturnValue({ ok: true, value: { ...JOB, title: 'Renamed' } });

    const res = await routeHandlers(Route).PATCH({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Renamed' }),
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: 'Renamed' });
    expect(patchJob).toHaveBeenCalledWith(expect.anything(), { title: 'Renamed' }, null, {
      hideEditorEmails: true,
    });
  });

  it('returns 404 for an unknown token', async () => {
    getJobByShareToken.mockResolvedValue(null);

    const res = await routeHandlers(Route).PATCH({
      params: { token: 'nope' },
      request: req('http://openminutes.test/api/share/nope', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Renamed' }),
      }),
    });

    expect(res.status).toBe(404);
  });
});

const VIEWER = { id: 'user-2', email: 'grace@example.test', token: 'tok-2' };

describe('GET /api/share/$token (account mode)', () => {
  it('demands sign-in before revealing anything', async () => {
    config.supabaseMode = true;
    tryAuthenticate.mockResolvedValue(null);

    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('auth_required');
    expect(getJobByShareToken).not.toHaveBeenCalled();
  });

  it('bounces the owner to their own workspace view', async () => {
    config.supabaseMode = true;
    tryAuthenticate.mockResolvedValue({ id: 'user-1', email: 'ada@example.test', token: null });
    getShareOwner.mockResolvedValue('user-1');

    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.job).toBeNull();
    expect(body.redirectTo).toBe('/workspace/job-1');
  });

  it('marks a listed editor as able to edit', async () => {
    config.supabaseMode = true;
    tryAuthenticate.mockResolvedValue(VIEWER);
    getShareOwner.mockResolvedValue(null);
    isShareEditor.mockResolvedValue(true);

    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.role).toBe('editor');
    expect(toPublicJob).toHaveBeenCalledWith(expect.anything(), { hideEditorEmails: true });
  });

  it('keeps unlisted accounts read-only', async () => {
    config.supabaseMode = true;
    tryAuthenticate.mockResolvedValue(VIEWER);
    getShareOwner.mockResolvedValue(null);
    isShareEditor.mockResolvedValue(false);

    const res = await routeHandlers(Route).GET({ params: { token: 'tok' }, request: req() });

    expect(res.status).toBe(200);
    expect((await res.json()).role).toBe('viewer');
  });
});

describe('PATCH /api/share/$token (account mode)', () => {
  it('rejects owner-only fields instead of applying them', async () => {
    config.supabaseMode = true;
    requireShareWrite.mockResolvedValue({ id: VIEWER.id, email: VIEWER.email, token: null });
    validatePatch.mockReturnValue({ ok: true, value: { title: 'Hijacked' } });

    const res = await routeHandlers(Route).PATCH({
      params: { token: 'tok' },
      request: req('http://openminutes.test/api/share/tok', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Hijacked' }),
      }),
    });

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('owner_only');
    expect(writeSharedJob).not.toHaveBeenCalled();
  });
});

describe('POST /api/share/$token/structured-minutes (account mode)', () => {
  function smRequest(body: unknown): Request {
    return req('http://openminutes.test/api/share/tok/structured-minutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function smHandler() {
    config.supabaseMode = true;
    const { Route: SmRoute } = await import('./share/$token/structured-minutes');
    return routeHandlers(SmRoute).POST;
  }

  it('demands sign-in even for reading minutes', async () => {
    tryAuthenticate.mockResolvedValue(null);

    const res = await (await smHandler())({ params: { token: 'tok' }, request: smRequest({}) });

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('auth_required');
  });

  it('refuses regeneration from the share surface', async () => {
    tryAuthenticate.mockResolvedValue(VIEWER);

    const res = await (await smHandler())({
      params: { token: 'tok' },
      request: smRequest({ regenerate: true }),
    });

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('owner_only');
    expect(runStructuredMinutes).not.toHaveBeenCalled();
  });

  it('serves persisted minutes to any signed-in viewer', async () => {
    tryAuthenticate.mockResolvedValue(VIEWER);
    getJobByShareToken.mockResolvedValue({
      ...JOB,
      status: 'completed',
      structuredMinutes: { title: 'Weekly sync', participants: [], agenda: [] },
    });

    const res = await (await smHandler())({ params: { token: 'tok' }, request: smRequest({}) });

    expect(res.status).toBe(200);
    expect((await res.json()).title).toBe('Weekly sync');
    expect(runStructuredMinutes).not.toHaveBeenCalled();
  });

  it('explains when no minutes exist yet', async () => {
    tryAuthenticate.mockResolvedValue(VIEWER);

    const res = await (await smHandler())({ params: { token: 'tok' }, request: smRequest({}) });

    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('minutes_missing');
  });
});
