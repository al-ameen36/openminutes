import type { QueryClient } from '@tanstack/react-query';

import type { Job, JobStatus } from '~/shared/types';

/** Polls until a job reaches a terminal state; false once it has. */
export function pollUntilDone(status: JobStatus | undefined, hasError: boolean): false | number {
  if (hasError) return false;
  if (status === 'completed' || status === 'failed') return false;
  return 1500;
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
