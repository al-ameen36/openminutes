import { describe, expect, it, vi } from 'vitest';

vi.mock('~/server/config', () => ({
  config: { supabase: { enabled: false } },
}));

vi.mock('~/server/store', () => ({
  checkLocalStorageReachable: vi.fn(async () => null),
}));

vi.mock('~/server/supabaseStore', () => ({
  checkStorageReachable: vi.fn(async () => null),
}));

import { Route } from './health';

type HandlerCtx = { params?: Record<string, string>; request?: Request };

type RouteLike = { options: { server?: { handlers?: unknown } } };

function routeHandlers(route: RouteLike): Record<string, (input: HandlerCtx) => Promise<Response>> {
  return (route.options.server?.handlers ?? {}) as Record<
    string,
    (input: HandlerCtx) => Promise<Response>
  >;
}

describe('health route', () => {
  it('reports ok when the local store is reachable', async () => {
    const res = await routeHandlers(Route).GET({});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});
