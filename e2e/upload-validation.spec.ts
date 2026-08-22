import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * Upload hardening: client-supplied ids (upload/job/part) are used as
 * filesystem path segments, so traversal escapes and separator characters must
 * be rejected before anything is staged or written.
 *
 * Runs against the local dev server in any auth mode. When the stack requires
 * a session (Supabase mode), `beforeAll` signs in with E2E_EMAIL/E2E_PASSWORD
 * and runs the probes with a bearer token. Without credentials on a protected
 * stack the requests 401 before reaching the validators, so those tests skip.
 */
test.describe('upload validation', () => {
  // Set by beforeAll: 'open' when the staging endpoint accepts anonymous
  // callers (legacy mode), 'protected' when it demands a session first.
  let mode: 'open' | 'protected' = 'open';
  // Shared request context carrying a valid session on protected stacks.
  // Created manually (not from the { request } fixture) because a
  // worker-scoped fixture must not be reused inside individual tests.
  let authedApi: APIRequestContext | null = null;

  test.beforeAll(async ({ browser, playwright, request }) => {
    const res = await request.post('/api/transcribe/part', {
      headers: {
        'x-openminutes-upload-id': 'probe',
        'x-openminutes-filename': 'probe.ogg',
      },
      data: Buffer.alloc(0),
    });
    mode = res.status() === 401 ? 'protected' : 'open';
    if (mode === 'open') return;

    const email = process.env.E2E_EMAIL ?? '';
    const password = process.env.E2E_PASSWORD ?? '';
    if (!email || !password) return;

    const token = await signInForToken(browser, email, password);
    if (!token) return;

    authedApi = await playwright.request.newContext({
      baseURL: 'http://localhost:3000',
      extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
  });

  test.afterAll(async () => {
    if (authedApi) await authedApi.dispose();
  });

  /** Per-test request context: session-carrying on protected stacks. */
  function apiFor(request: APIRequestContext): APIRequestContext {
    return authedApi ?? request;
  }

  const skipReason = 'staging requires a signed-in session on this stack';

  test('rejects a traversal upload id on the staging endpoint', async ({ request }) => {
    test.skip(mode === 'protected' && !authedApi, skipReason);
    const res = await apiFor(request).post('/api/transcribe/part', {
      headers: {
        'x-openminutes-upload-id': '../../escape',
        'x-openminutes-filename': 'meeting.ogg',
      },
      data: Buffer.alloc(16),
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_upload_id' } });
  });

  test('rejects a traversal upload id on the batch endpoint', async ({ request }) => {
    test.skip(mode === 'protected' && !authedApi, skipReason);
    const res = await apiFor(request).post('/api/transcribe/batch', {
      data: {
        uploadId: '../../escape',
        parts: [{ filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_upload_id' } });
  });

  test('rejects a traversal job id when appending', async ({ request }) => {
    test.skip(mode === 'protected' && !authedApi, skipReason);
    const res = await apiFor(request).post('/api/transcribe/batch', {
      data: {
        uploadId: 'e2e-probe',
        jobId: '../target',
        parts: [{ filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_job_id' } });
  });

  test('rejects a traversal part id in the manifest', async ({ request }) => {
    test.skip(mode === 'protected' && !authedApi, skipReason);
    const res = await apiFor(request).post('/api/transcribe/batch', {
      data: {
        uploadId: 'e2e-probe',
        parts: [{ partId: '../sneak', filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_part_id' } });
  });

  test('rejects a part id that was never staged', async ({ request }) => {
    test.skip(mode === 'protected' && !authedApi, skipReason);
    const res = await apiFor(request).post('/api/transcribe/batch', {
      data: {
        uploadId: 'e2e-probe',
        parts: [{ partId: crypto.randomUUID(), filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: 'part_not_found' } });
  });

  test('rejects an unsupported filename extension', async ({ request }) => {
    test.skip(mode === 'protected' && !authedApi, skipReason);
    const res = await apiFor(request).post('/api/transcribe/part', {
      headers: {
        'x-openminutes-upload-id': 'e2e-probe',
        'x-openminutes-filename': 'payload.exe',
      },
      data: Buffer.alloc(16),
    });
    expect(res.status()).toBe(415);
  });
});

/**
 * Signs in through the real UI and returns the Supabase access token stored in
 * localStorage, or null when sign-in fails. The session is stored by
 * supabase-js under a per-project `sb-<ref>-auth-token` key.
 */
async function signInForToken(
  browser: Browser,
  email: string,
  password: string,
): Promise<string | null> {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, email, password);
    const token = await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.endsWith('-auth-token')) {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw) as { access_token?: string };
            if (typeof parsed.access_token === 'string') return parsed.access_token;
          } catch {
            // malformed entry; try the next key
          }
        }
      }
      return null;
    });
    return token;
  } finally {
    await context.close();
  }
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/', { timeout: 30_000 });
}
