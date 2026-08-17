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
  originalTranscript: null,
  transcriptEdits: [
    {
      by: 'ada@example.com',
      at: '2026-01-03T00:00:00.000Z',
      change: {
        covered: [{ segment: 0, word: 2 }],
        before: [{ text: 'Wrangling', confidence: 0.92 }],
        after: 'Meeting',
      },
    },
  ],
  notes: [
    {
      id: 'note-1',
      paraId: 0,
      text: 'Follow up on the budget.',
      by: 'ada@example.com',
      at: '2026-01-03T00:30:00.000Z',
    },
  ],
  structuredMinutes: null,
  structuredMinutesStale: false,
  shareToken: 'share-tok',
  sharePasswordHash: 'bcrypt-hash',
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
      storagePath: 'user-abc/job-1.wav',
    },
  ],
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
    expect((row.data.audios as { filePath?: string }[])[0].filePath).toBeUndefined();
    expect(row.data.id).toBe('job-1');
  });

  it('round-trips the pristine transcript and edit history through a row', () => {
    const transcript = {
      id: 'job-1',
      language: 'en',
      durationMs: 60_000,
      source: 'mock' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      segments: [
        {
          startMs: 0,
          endMs: 4000,
          speaker: 'S1',
          text: 'Meeting today.',
          words: [
            { text: 'Meeting', confidence: 0.95 },
            { text: 'today.', confidence: 0.9, punctuation: '.' },
          ],
        },
      ],
    };
    const edited = {
      ...job,
      transcript,
      originalTranscript: transcript,
      transcriptEdits: [
        {
          by: 'ada@example.com',
          at: '2026-01-03T00:00:00.000Z',
          change: {
            covered: [{ segment: 0, word: 2 }],
            before: [{ text: 'Wrangling', confidence: 0.92 }],
            after: 'Meeting',
          },
        },
      ],
    };
    const rebuilt = rowToJob(jobToRow(edited));
    expect(rebuilt.transcript).toEqual(transcript);
    expect(rebuilt.originalTranscript).toEqual(transcript);
    expect(rebuilt.transcriptEdits).toEqual(edited.transcriptEdits);
  });

  it('round-trips a job through a row', () => {
    const rebuilt = rowToJob(jobToRow(job));
    expect(rebuilt.id).toBe(job.id);
    expect(rebuilt.ownerId).toBe(job.ownerId);
    expect(rebuilt.title).toBe(job.title);
    expect(rebuilt.speakerNames).toEqual(job.speakerNames);
    expect(rebuilt.audios).toHaveLength(1);
    expect(rebuilt.audios[0].filename).toBe(job.audios[0].filename);
    expect(rebuilt.audios[0].durationMs).toBe(job.audios[0].durationMs);
    expect(rebuilt.audios[0].startOffsetMs).toBe(0);
    // Transcript edit history (including the word change detail) survives a
    // row round-trip.
    expect(rebuilt.transcriptEdits).toEqual(job.transcriptEdits);
    // User-added notes survive a row round-trip.
    expect(rebuilt.notes).toEqual(job.notes);
    // Stage path is never persisted, so it comes back empty.
    expect(rebuilt.audios[0].filePath).toBe('');
    // Retained buckets object survives for re-fetching after a cold start.
    expect(rebuilt.audios[0].storagePath).toBe('user-abc/job-1.wav');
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
      audios: [
        {
          id: 'part-1',
          filename: 'meet.wav',
          size: 1,
          mimeType: null,
          durationMs: null,
          startOffsetMs: 0,
        },
      ],
      shareEnabled: true,
      shareRequiresPassword: true,
    };
    const rebuilt = sharedJobFromRpc(value);
    expect(rebuilt).not.toBeNull();
    expect(rebuilt!.ownerId).toBeNull();
    expect(rebuilt!.sharePasswordHash).toBeNull();
    expect(rebuilt!.shareRequiresPassword).toBe(true);
    expect((rebuilt as unknown as { audio?: unknown }).audio).toBeUndefined();
    expect(rebuilt!.audios).toHaveLength(1);
    // Local and bucket paths never leave the server.
    expect(rebuilt!.audios[0].filePath).toBe('');
    expect(rebuilt!.audios[0].storagePath).toBeUndefined();
  });
});
