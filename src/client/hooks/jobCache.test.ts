import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_POLL_MS, MIN_ACTIVE_POLL_MS, PROCESSING_POLL_MS, pollUntilDone } from './jobCache';

import type { Job, TranscriptEdit } from '~/shared/types';

const NOW = 1_750_000_000_000;

function job(
  status: Job['status'],
  edits: Pick<TranscriptEdit, 'at'>[] = [],
): Pick<Job, 'status' | 'transcriptEdits'> {
  const transcriptEdits: TranscriptEdit[] = edits.map((edit) => ({ by: null, ...edit }));
  return { status, transcriptEdits };
}

function at(msAgo: number): string {
  return new Date(NOW - msAgo).toISOString();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('pollUntilDone', () => {
  it('stops polling once a job errors', () => {
    expect(pollUntilDone(job('completed'), true)).toBe(false);
  });

  it('stops polling on failed jobs', () => {
    expect(pollUntilDone(job('failed'), false)).toBe(false);
  });

  it('polls fast while a job is queued or transcribing', () => {
    expect(pollUntilDone(job('queued'), false)).toBe(PROCESSING_POLL_MS);
    expect(pollUntilDone(job('transcribing'), false)).toBe(PROCESSING_POLL_MS);
    expect(pollUntilDone(undefined, false)).toBe(PROCESSING_POLL_MS);
  });

  it('polls at the default cadence for a completed job with no edits', () => {
    expect(pollUntilDone(job('completed'), false)).toBe(DEFAULT_POLL_MS);
  });

  it('tightens toward the active cadence while edits land frequently', () => {
    vi.setSystemTime(NOW);
    expect(pollUntilDone(job('completed', [{ at: at(2_000) }]), false)).toBe(MIN_ACTIVE_POLL_MS);
  });

  it('scales the cadence with the newest edit age', () => {
    vi.setSystemTime(NOW);
    expect(pollUntilDone(job('completed', [{ at: at(8_000) }]), false)).toBe(8_000);
  });

  it('relaxes to the default cadence when the newest edit is old', () => {
    vi.setSystemTime(NOW);
    expect(pollUntilDone(job('completed', [{ at: at(30_000) }]), false)).toBe(DEFAULT_POLL_MS);
  });

  it('falls back to the default cadence on an unparseable edit timestamp', () => {
    expect(pollUntilDone(job('completed', [{ at: 'not-a-date' }]), false)).toBe(DEFAULT_POLL_MS);
  });
});
