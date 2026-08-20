import { randomBytes, scryptSync } from 'node:crypto';
import { hashSync, compareSync } from 'bcryptjs';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StoredJob } from './jobs';
import { bcryptForPgCrypt, toPublicJob } from './jobs';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

function localShareHash(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function job(overrides: Partial<StoredJob> = {}): StoredJob {
  return {
    id: 'job-1',
    ownerId: 'user-abc',
    title: 'Weekly sync',
    status: 'completed',
    speakerNames: {},
    transcript: null,
    originalTranscript: null,
    transcriptEdits: [],
    notes: [],
    structuredMinutes: null,
    structuredMinutesStale: false,
    shareToken: 'share-tok',
    sharePasswordHash: null,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    audios: [
      {
        id: 'part-1',
        filename: 'meet.wav',
        size: 1024,
        mimeType: 'audio/wav',
        durationMs: 60_000,
        startOffsetMs: 0,
        filePath: '/tmp/openminutes/job-1.wav',
      },
    ],
    ...overrides,
  };
}

describe('requireShareWrite (account gate)', () => {
  it('keeps anonymous editing on public links when account auth is off', async () => {
    // No SUPABASE_* env: local/legacy mode, where accounts don't exist.
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();
    const { requireShareWrite } = await import('./share');
    const request = new Request('http://openminutes.test/api/share/tok', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(await requireShareWrite(request, job({ sharePasswordHash: null }), 'tok')).toEqual({
      id: null,
      email: null,
      token: null,
    });
  });

  it('still enforces the link password when account auth is off', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();
    const { requireShareWrite } = await import('./share');
    const request = new Request('http://openminutes.test/api/share/tok', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await requireShareWrite(
      request,
      job({ sharePasswordHash: localShareHash('s3cret') }),
      'tok',
    );
    expect(res).toBeInstanceOf(Response);
    expect((await (res as Response).json()).error.code).toBe('share_password_required');
  });

  it('demands a signed-in account for shared edits when Supabase auth is enabled', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'publishable-key');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'service-role-key');
    const { requireShareWrite } = await import('./share');
    // The link password is sent and would be correct; the missing account is
    // the only reason this write is rejected.
    const request = new Request('http://openminutes.test/api/share/tok', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-share-password': 's3cret',
      },
    });
    const res = await requireShareWrite(request, job({ sharePasswordHash: null }), 'tok');
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(401);
    expect((await (res as Response).json()).error.code).toBe('auth_required');
  });
});

describe('sharedViewAccessOk (view gate)', () => {
  it('keeps a password-protected link locked until the password matches', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();
    const { sharedViewAccessOk } = await import('./share');
    const protectedJob = job({ sharePasswordHash: localShareHash('s3cret') });
    expect(await sharedViewAccessOk(protectedJob, 'tok', 's3cret')).toBe(true);
    expect(await sharedViewAccessOk(protectedJob, 'tok', 'wrong')).toBe(false);
  });

  it('is open for links without a password', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();
    const { sharedViewAccessOk } = await import('./share');
    expect(await sharedViewAccessOk(job({ sharePasswordHash: null }), 'tok', '')).toBe(true);
  });
});

describe('toPublicJob (share boundary)', () => {
  it('keeps editor emails in the owner view', () => {
    const edits = [{ by: 'ada@example.com', at: '2026-01-03T00:00:00.000Z' }];
    const pub = toPublicJob(job({ transcriptEdits: edits }));
    expect(pub.transcriptEdits).toEqual(edits);
  });

  it('hides editor emails from share consumers but keeps the timestamps', () => {
    const pub = toPublicJob(
      job({
        transcriptEdits: [{ by: 'ada@example.com', at: '2026-01-03T00:00:00.000Z' }],
      }),
      { hideEditorEmails: true },
    );
    expect(pub.transcriptEdits).toEqual([{ by: null, at: '2026-01-03T00:00:00.000Z' }]);
  });

  it('keeps note author emails in the owner view', () => {
    const notes = [
      {
        id: 'n1',
        paraId: 0,
        text: 'Hi',
        by: 'ada@example.com',
        at: '2026-01-03T00:00:00.000Z',
      },
    ];
    const pub = toPublicJob(job({ notes }));
    expect(pub.notes).toEqual(notes);
  });

  it('hides note author emails from share consumers', () => {
    const pub = toPublicJob(
      job({
        notes: [
          {
            id: 'n1',
            paraId: 0,
            text: 'Hi',
            by: 'ada@example.com',
            at: '2026-01-03T00:00:00.000Z',
          },
        ],
      }),
      { hideEditorEmails: true },
    );
    expect(pub.notes).toEqual([
      {
        id: 'n1',
        paraId: 0,
        text: 'Hi',
        by: null,
        at: '2026-01-03T00:00:00.000Z',
      },
    ]);
  });
});

describe('share password hashing (supabase mode)', () => {
  it('stores pgcrypto-compatible $2a$ hashes that still verify as bcrypt', () => {
    // bcryptjs emits $2b$; Postgres pgcrypto crypt() only parses $2a$. This is
    // the regression that made every share password "incorrect".
    const raw = hashSync('a', 10);
    expect(raw.startsWith('$2b$')).toBe(true);

    const stored = bcryptForPgCrypt(raw);
    expect(stored.startsWith('$2a$')).toBe(true);

    // The rewritten hash must still validate against the same password.
    expect(compareSync('a', stored)).toBe(true);
    expect(compareSync('wrong', stored)).toBe(false);
    // Stable variant rewriters leave $2a$ (and non-bcrypt gibberish) untouched.
    expect(bcryptForPgCrypt('$2a$10$already')).toBe('$2a$10$already');
    expect(bcryptForPgCrypt('$2y$10$already')).toBe('$2y$10$already');
  });
});
