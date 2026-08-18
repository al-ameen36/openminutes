import type { QueryClient } from '@tanstack/react-query';

import type { Job } from '~/shared/types';

/** Poll cadence while a job is still queued or transcribing. */
export const PROCESSING_POLL_MS = 1500;
/** Poll cadence for a finished job with no recent edits. */
export const DEFAULT_POLL_MS = 10_000;
/** Fastest poll cadence, reached while edits are landing frequently. */
export const MIN_ACTIVE_POLL_MS = 5_000;

/** Returns the next poll delay in ms, or false once polling can stop.
 *
 * Finished jobs poll adaptively: the interval tracks the age of the newest
 * transcript edit, so a flurry of edits tightens the cadence toward 5s while
 * an idle transcript relaxes it back to the 10s default. */
export function pollUntilDone(
  job: Pick<Job, 'status' | 'transcriptEdits'> | undefined,
  hasError: boolean,
): false | number {
  if (hasError) return false;
  if (!job) return PROCESSING_POLL_MS;
  if (job.status === 'failed') return false;
  if (job.status !== 'completed') return PROCESSING_POLL_MS;
  const lastEditAt = Date.parse(job.transcriptEdits[0]?.at ?? '');
  if (Number.isNaN(lastEditAt)) return DEFAULT_POLL_MS;
  const ageMs = Date.now() - lastEditAt;
  return Math.min(DEFAULT_POLL_MS, Math.max(MIN_ACTIVE_POLL_MS, ageMs));
}

/** Writes a fresh job into the `['job', jobId]` cache slot. */
export function syncJob(queryClient: QueryClient, jobId: string, job: Job): void {
  queryClient.setQueryData(['job', jobId], job);
}

/** Marks a job's structured minutes as fresh after a (re)generation. */
export function withStructuredMinutes(
  job: Job,
  minutes: NonNullable<Job['structuredMinutes']>,
): Job {
  return { ...job, structuredMinutes: minutes, structuredMinutesStale: false };
}
