import { describe, expect, it } from 'vitest';

import type { StoredJob } from './jobs';
import { sharedJobFromRpc, jobToRow, rowToJob } from './supabaseStore';

const job: StoredJob = {
  id: 'job-1',
  ownerId: 'user-abc',
  title: 'Weekly sync',
  status: 'completed',
  speakerNames: { S1: 'Ada' },
  transcript: null,
  transcriptEdits: [{ by: 'ada@example.com', at: '2026-01-03T00:00:00.000Z' }],
  structuredMinutes: null,
  structuredMinutesStale: false,
  shareToken: 'share-tok',
  sharePasswordHash: 'bcrypt-hash',
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  audio: {
    filename: 'meet.wav',
    size: 1024,
    mimeType: 'audio/wav',
    durationMs: 60_000,
    filePath: '/tmp/openminutes/job-1.wav',
  },
};

describe('job row serialization', () => {
  it('keeps owner/share fields on the row columns, off the public data', () => {
    const row = jobToRow(job);
    expect(row.owner_id).toBe('user-abc');
    expect(row.share_token).toBe('share-tok');
    expect(row.share_password_hash).toBe('bcrypt-hash');
    expect(row.data.ownerId).toBeUndefined();
    expect(row.data.shareToken).toBeUndefined();
    expect(row.data.sharePasswordHash).toBeUndefined();
    expect(row.data.shareEnabled).toBeUndefined();
    // The local file path must never leave the server.
    expect((row.data.audio as { filePath?: string }).filePath).toBeUndefined();
    expect(row.data.id).toBe('job-1');
  });

  it('round-trips a job through a row', () => {
    const rebuilt = rowToJob(jobToRow(job));
    expect(rebuilt.id).toBe(job.id);
    expect(rebuilt.ownerId).toBe(job.ownerId);
    expect(rebuilt.title).toBe(job.title);
    expect(rebuilt.speakerNames).toEqual(job.speakerNames);
    expect(rebuilt.audio.filename).toBe(job.audio.filename);
    expect(rebuilt.audio.durationMs).toBe(job.audio.durationMs);
    // Transcript edit history survives a row round-trip.
    expect(rebuilt.transcriptEdits).toEqual(job.transcriptEdits);
    // Stage path is never persisted, so it comes back empty.
    expect(rebuilt.audio.filePath).toBe('');
  });
});

describe('shared job reconstruction', () => {
  it('drops owner/share-password fields and flags the lock state', () => {
    const value = {
      id: 'job-1',
      title: 'Weekly sync',
      status: 'completed',
      speakerNames: {},
      structuredMinutesStale: false,
      audio: { filename: 'meet.wav', size: 1, mimeType: null, durationMs: null },
      shareEnabled: true,
      shareRequiresPassword: true,
    };
    const rebuilt = sharedJobFromRpc(value);
    expect(rebuilt).not.toBeNull();
    expect(rebuilt!.ownerId).toBeNull();
    expect(rebuilt!.sharePasswordHash).toBeNull();
    expect(rebuilt!.shareRequiresPassword).toBe(true);
    expect(rebuilt!.audio.filePath).toBe('');
  });
});
