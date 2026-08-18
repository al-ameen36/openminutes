import { expect, test } from '@playwright/test';

/**
 * Upload hardening: client-supplied ids (upload/job/part) are used as
 * filesystem path segments, so traversal escapes and separator characters must
 * be rejected before anything is staged or written.
 *
 * Runs against the local dev server in any auth mode. When the stack requires
 * a session (Supabase mode), the requests 401 before reaching the validators,
 * so those tests skip — they are exercised on the legacy/CI stack where no
 * sign-in is required.
 */
test.describe('upload validation', () => {
  // Set by beforeAll: 'open' when the staging endpoint accepts anonymous
  // callers (legacy mode), 'protected' when it demands a session first.
  let mode: 'open' | 'protected' = 'open';

  test.beforeAll(async ({ request }) => {
    const res = await request.post('/api/transcribe/part', {
      headers: {
        'x-openminutes-upload-id': 'probe',
        'x-openminutes-filename': 'probe.ogg',
      },
      data: Buffer.alloc(0),
    });
    mode = res.status() === 401 ? 'protected' : 'open';
  });

  test('rejects a traversal upload id on the staging endpoint', async ({ request }) => {
    test.skip(mode === 'protected', 'staging requires a signed-in session on this stack');
    const res = await request.post('/api/transcribe/part', {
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
    test.skip(mode === 'protected', 'batch requires a signed-in session on this stack');
    const res = await request.post('/api/transcribe/batch', {
      data: {
        uploadId: '../../escape',
        parts: [{ filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_upload_id' } });
  });

  test('rejects a traversal job id when appending', async ({ request }) => {
    test.skip(mode === 'protected', 'batch requires a signed-in session on this stack');
    const res = await request.post('/api/transcribe/batch', {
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
    test.skip(mode === 'protected', 'batch requires a signed-in session on this stack');
    const res = await request.post('/api/transcribe/batch', {
      data: {
        uploadId: 'e2e-probe',
        parts: [{ partId: '../sneak', filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_part_id' } });
  });

  test('rejects a part id that was never staged', async ({ request }) => {
    test.skip(mode === 'protected', 'batch requires a signed-in session on this stack');
    const res = await request.post('/api/transcribe/batch', {
      data: {
        uploadId: 'e2e-probe',
        parts: [{ partId: crypto.randomUUID(), filename: 'meeting.ogg', size: 16 }],
      },
    });
    expect(res.status()).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: 'part_not_found' } });
  });

  test('rejects an unsupported filename extension', async ({ request }) => {
    test.skip(mode === 'protected', 'staging requires a signed-in session on this stack');
    const res = await request.post('/api/transcribe/part', {
      headers: {
        'x-openminutes-upload-id': 'e2e-probe',
        'x-openminutes-filename': 'payload.exe',
      },
      data: Buffer.alloc(16),
    });
    expect(res.status()).toBe(415);
  });
});
