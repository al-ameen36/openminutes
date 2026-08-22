import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authenticate = vi.hoisted(() => vi.fn());
const getJobForUser = vi.hoisted(() => vi.fn());
const saveShareEditors = vi.hoisted(() => vi.fn());

const config = vi.hoisted(() => ({
  supabaseMode: true,
}));

vi.mock('~/server/auth', () => ({ authenticate }));
vi.mock('~/server/jobs', () => ({ getJobForUser }));
vi.mock('~/server/supabaseStore', () => ({ saveShareEditors }));
vi.mock('~/server/config', () => ({
  config,
  // Getter so tests can flip the mode without re-importing the route.
  get supabaseMode() {
    return config.supabaseMode;
  },
}));

import { Route } from './editors';

const JOB = {
  id: 'job-1',
  ownerId: 'user-1',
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
  editors: [],
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  audios: [],
};

const OWNER = { id: 'user-1', email: 'ada@example.test', token: null };

function req(body?: unknown): Request {
  return new Request('http://openminutes.test/api/jobs/job-1/share/editors', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

type HandlerCtx = { params?: Record<string, string>; request: Request };

type RouteLike = { options: { server?: { handlers?: unknown } } };

function routeHandlers(route: RouteLike): Record<string, (input: HandlerCtx) => Promise<Response>> {
  return (route.options.server?.handlers ?? {}) as Record<
    string,
    (input: HandlerCtx) => Promise<Response>
  >;
}

beforeEach(() => {
  config.supabaseMode = true;
  vi.resetAllMocks();
  authenticate.mockResolvedValue(OWNER);
  getJobForUser.mockResolvedValue({ ...JOB });
  saveShareEditors.mockResolvedValue(true);
});

afterEach(() => {
  config.supabaseMode = false;
});

describe('PUT /api/jobs/$jobId/share/editors', () => {
  it('saves the normalized list and returns it', async () => {
    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: [' Ada@Example.COM ', 'grace@example.test', 'ada@example.com'] }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      editors: ['ada@example.com', 'grace@example.test'],
    });
    expect(saveShareEditors).toHaveBeenCalledWith('job-1', 'user-1', [
      'ada@example.com',
      'grace@example.test',
    ]);
  });

  it('rejects the request outside account mode', async () => {
    config.supabaseMode = false;

    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: ['ada@example.test'] }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('unavailable');
    expect(saveShareEditors).not.toHaveBeenCalled();
  });

  it('passes the auth rejection through untouched', async () => {
    const rejected = new Response(null, { status: 401 });
    authenticate.mockResolvedValue(rejected);

    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: [] }),
    });

    expect(res).toBe(rejected);
  });

  it('demands a real account id even when a token verifies', async () => {
    authenticate.mockResolvedValue({ id: null, email: null, token: null });

    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: [] }),
    });

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('auth_required');
  });

  it('hides the workspace from non-owners', async () => {
    getJobForUser.mockResolvedValue(null);

    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: [] }),
    });

    expect(res.status).toBe(404);
    expect(saveShareEditors).not.toHaveBeenCalled();
  });

  it('requires the editors array in the body', async () => {
    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ emails: ['ada@example.test'] }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_body');
    expect(saveShareEditors).not.toHaveBeenCalled();
  });

  it('rejects a body that is not JSON at all', async () => {
    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req(),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_body');
  });

  it('rejects non-string entries', async () => {
    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: ['ada@example.test', 42] }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_email');
  });

  it('rejects malformed and overlong addresses', async () => {
    for (const email of ['not-an-email', `${'a'.repeat(310)}@example.test`]) {
      const res = await routeHandlers(Route).PUT({
        params: { jobId: 'job-1' },
        request: req({ editors: [email] }),
      });

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe('invalid_email');
    }
    expect(saveShareEditors).not.toHaveBeenCalled();
  });

  it('caps the list at fifty distinct editors', async () => {
    const editors = Array.from({ length: 51 }, (_, i) => `editor${i}@example.test`);

    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors }),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('too_many_editors');
    expect(saveShareEditors).not.toHaveBeenCalled();
  });

  it('reports a failed save instead of pretending it worked', async () => {
    saveShareEditors.mockResolvedValue(false);

    const res = await routeHandlers(Route).PUT({
      params: { jobId: 'job-1' },
      request: req({ editors: ['ada@example.test'] }),
    });

    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe('editors_save_failed');
  });
});
