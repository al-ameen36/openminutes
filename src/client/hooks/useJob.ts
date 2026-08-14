import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import type { Job, Transcript } from '~/shared/types';
import { isReady, useAuth } from '~/client/auth/session';
import {
  deleteJob,
  deleteJobPart,
  getJob,
  listJobs,
  renameJob,
  retimeJobPart,
  retryTranscription,
  saveSpeakerNames,
  saveTranscript,
} from '~/client/lib/api';

export function useJobs() {
  const auth = useAuth();
  return useQuery({
    queryKey: ['jobs'],
    queryFn: () => listJobs(),
    // Don't fire a token-less request while auth is still booting: it would
    // come back `auth_required`, and gating it avoids that wasted round-trip.
    enabled: isReady(auth),
  });
}

export function useDeleteJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => deleteJob(jobId),
    onSuccess: (_, jobId) => {
      queryClient.removeQueries({ queryKey: ['job', jobId] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

/** Removes a meeting audio part; the job flips to transcribing and completes
 * again with the shortened timeline. */
export function useDeleteJobPart(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (partId: string) => deleteJobPart(jobId!, partId),
    onSuccess: (job) => {
      queryClient.setQueryData(['job', jobId], job);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

/** Moves a part to a new start time; later parts cascade along. */
export function useRetimeJobPart(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ partId, startOffsetMs }: { partId: string; startOffsetMs: number }) =>
      retimeJobPart(jobId!, partId, startOffsetMs),
    onSuccess: (job) => {
      queryClient.setQueryData(['job', jobId], job);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

export function useJob(jobId: string | null) {
  const auth = useAuth();
  return useQuery({
    queryKey: ['job', jobId],
    queryFn: () => getJob(jobId!),
    enabled: Boolean(jobId) && isReady(auth),
    refetchInterval: (query) => {
      // A failed lookup (e.g. a 404 for a job that no longer exists) should
      // not keep polling forever — nothing will change server-side.
      if (query.state.error) return false;
      const status = query.state.data?.status;
      if (status === 'completed' || status === 'failed') return false;
      return 1500;
    },
  });
}

export function useRetryJob(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => retryTranscription(jobId!),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['job', jobId] }),
  });
}

/** Persists a corrected transcript and syncs it back into the job cache. */
export function useSaveTranscript(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transcript: Transcript) => saveTranscript(jobId!, transcript),
    onSuccess: (job) => queryClient.setQueryData(['job', jobId], job),
  });
}

/** Renames a job. Applies the new title optimistically and reverts it if the
 * server rejects the update. */
export function useRenameJob(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => renameJob(jobId!, title),
    onMutate: async (title) => {
      await queryClient.cancelQueries({ queryKey: ['job', jobId] });
      const previous = queryClient.getQueryData<Job>(['job', jobId]);
      queryClient.setQueryData<Job>(['job', jobId], (old) => (old ? { ...old, title } : old));
      return { previous };
    },
    onError: (_err, _title, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['job', jobId], context.previous);
      }
    },
    onSuccess: (job) => queryClient.setQueryData(['job', jobId], job),
  });
}

/** Persists speaker name overrides and syncs them back into the job cache. */
export function useSaveSpeakerNames(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (speakerNames: Record<string, string>) => saveSpeakerNames(jobId!, speakerNames),
    onSuccess: (job) => queryClient.setQueryData(['job', jobId], job),
  });
}

export type { Job };
