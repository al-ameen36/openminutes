import { existsSync } from 'node:fs';
import { mkdtemp, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const { deleteAudioObject, pruneExpiredJobs, upsertOwnedJob } = vi.hoisted(() => ({
  deleteAudioObject: vi.fn(async () => {}),
  pruneExpiredJobs: vi.fn<(cutoff: Date) => Promise<number>>(async () => 0),
  upsertOwnedJob: vi.fn(async () => true),
}));

vi.mock('./supabaseStore', () => ({
  downloadAudioObjectToFile: vi.fn(async () => {}),
  deleteAudioObject,
  deleteOwnedJob: vi.fn(async () => true),
  upsertOwnedJob,
  getOwnedJob: vi.fn(async () => null),
  getSharedJob: vi.fn(async () => null),
  listOwnedJobs: vi.fn(async () => []),
  sharedJobFromRpc: vi.fn(() => null),
  failStaleJobs: vi.fn(async () => {}),
  pruneExpiredJobs,
}));

let dir: string;
let jobs: typeof import('./jobs');

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'om-sweep-'));
  vi.stubEnv('OPENMINUTES_DATA_DIR', dir);
  vi.stubEnv('JOB_TTL_MS', '1000');
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
  vi.stubEnv('CRON_SECRET', '');
  deleteAudioObject.mockClear();
  pruneExpiredJobs.mockClear();
  upsertOwnedJob.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function load() {
  jobs = await import('./jobs');
}

function part(id: string, filename: string, filePath: string, storagePath?: string) {
  return {
    id,
    filename,
    size: 0,
    mimeType: 'audio/wav',
    durationMs: null,
    startOffsetMs: 0,
    autoOffset: true,
    filePath,
    ...(storagePath ? { storagePath } : {}),
  };
}

function expiredJob(id: string) {
  const job = jobs.createJob({
    ownerId: 'user-1',
    id,
    parts: [part(`${id}-part`, `${id}.wav`, join(dir, `${id}.wav`))],
  });
  // createJob stamps updatedAt=now; age it past the stubbed TTL by hand —
  // the stored entry is the same object this returns.
  job.updatedAt = new Date(Date.now() - 5_000).toISOString();
  return job;
}

describe('sweepAll (local mode)', () => {
  it('drops expired jobs and unlinks their retained audio files', async () => {
    await load();
    const doomed = expiredJob('job-old');
    await writeFile(doomed.audios[0].filePath, Buffer.from('old audio'));

    await jobs.sweepAll();

    expect(await jobs.getJobForUser('job-old', 'user-1')).toBeNull();
    expect(existsSync(doomed.audios[0].filePath)).toBe(false);
  });

  it('keeps fresh jobs and their files across the same sweep', async () => {
    await load();
    const alive = jobs.createJob({
      ownerId: null,
      id: 'job-fresh',
      parts: [part('fresh-part', 'fresh.wav', join(dir, 'fresh.wav'))],
    });
    await writeFile(alive.audios[0].filePath, Buffer.from('fresh audio'));

    await jobs.sweepAll();

    expect((await jobs.getJobForUser('job-fresh', null))?.id).toBe('job-fresh');
    expect(existsSync(alive.audios[0].filePath)).toBe(true);
  });

  it('reclaims aged orphaned files but never the snapshot or live parts', async () => {
    await load();
    const alive = jobs.createJob({
      ownerId: null,
      id: 'job-keep',
      parts: [part('keep-part', 'keep.wav', join(dir, 'keep.wav'))],
    });
    await writeFile(alive.audios[0].filePath, Buffer.from('kept audio'));
    const orphanOld = join(dir, 'staged-leftover.wav');
    const orphanFresh = join(dir, 'in-flight.tmp-upload');
    await writeFile(orphanOld, Buffer.from('orphan'));
    await writeFile(orphanFresh, Buffer.from('busy'));
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(orphanOld, old, old);

    await jobs.sweepAll();

    expect(existsSync(orphanOld)).toBe(false);
    expect(existsSync(orphanFresh)).toBe(true);
    expect(existsSync(alive.audios[0].filePath)).toBe(true);
  });
});

describe('sweepAll (supabase mode)', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test');
  });

  it('prunes the table with the TTL cutoff and deletes bucket objects', async () => {
    // Importing the module fires one sweep immediately; drop its calls so the
    // assertions describe the sweep this test triggers itself.
    await load();
    deleteAudioObject.mockClear();
    pruneExpiredJobs.mockClear();

    const doomed = expiredJob('job-cloud');
    // Give the part a bucket object so the sweep must reclaim it too.
    (doomed.audios[0] as { storagePath?: string }).storagePath = 'user-1/job-cloud/part.wav';

    await jobs.sweepAll();

    expect(await jobs.getJobForUser('job-cloud', 'user-1')).toBeNull();
    expect(deleteAudioObject).toHaveBeenCalledWith('user-1', 'user-1/job-cloud/part.wav');
    expect(pruneExpiredJobs).toHaveBeenCalledTimes(1);
    const cutoff = pruneExpiredJobs.mock.calls[0][0];
    expect(Date.now() - cutoff.getTime()).toBeGreaterThan(900);
    expect(cutoff.getTime() - (Date.now() - 1100)).toBeGreaterThan(-100);
  });
});
