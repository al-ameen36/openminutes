import { describe, expect, it } from 'vitest';

import { apiError, readJson, unsafeSegmentError } from './http';

describe('apiError', () => {
  it('builds the shared { error: { code, message } } shape', async () => {
    const res = apiError(400, 'invalid_body', 'Bad body.');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: 'invalid_body', message: 'Bad body.' } });
  });
});

describe('unsafeSegmentError', () => {
  it('accepts a safe id', () => {
    expect(unsafeSegmentError('abc-123_9', 'upload_id')).toBeNull();
    expect(unsafeSegmentError(undefined, 'upload_id')).toBeNull();
    expect(unsafeSegmentError('', 'upload_id')).toBeNull();
  });

  it('rejects a path traversal', () => {
    expect(unsafeSegmentError('../../etc/passwd', 'upload_id')).not.toBeNull();
    expect(unsafeSegmentError('a/b', 'upload_id')).not.toBeNull();
  });

  it('rejects a long id beyond the segment ceiling', () => {
    expect(unsafeSegmentError('x'.repeat(65), 'upload_id')).not.toBeNull();
  });

  it('rejects characters outside the safe alphabet', () => {
    expect(unsafeSegmentError('has space', 'upload_id')).not.toBeNull();
    expect(unsafeSegmentError('has.dot', 'upload_id')).not.toBeNull();
    expect(unsafeSegmentError('emoji😀', 'upload_id')).not.toBeNull();
  });

  it('uses the kind in the error code', async () => {
    const res = unsafeSegmentError('../x', 'job_id');
    expect(res?.status).toBe(400);
    expect((await res?.json())?.error.code).toBe('invalid_job_id');
  });
});

describe('readJson', () => {
  it('parses a JSON body', async () => {
    const req = new Request('http://x.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ a: 1 }),
    });
    await expect(readJson<{ a: number }>(req)).resolves.toEqual({ a: 1 });
  });

  it('returns null for a non-JSON body', async () => {
    const req = new Request('http://x.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    });
    await expect(readJson(req)).resolves.toBeNull();
  });
});
