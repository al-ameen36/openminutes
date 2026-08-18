import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import type { Job, Transcript, TranscriptChange, TranscriptNote } from '~/shared/types';
import { isReady, useAuth } from '~/client/auth/session';
import { pollUntilDone, syncJob } from '~/client/hooks/jobCache';
import {
  deleteJob,
  deleteJobPart,
  getJob,
  listJobs,
  renameJob,
  reorderJobParts,
  retimeJobPart,
  retryTranscription,
  saveNotes,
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
      syncJob(queryClient, jobId!, job);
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
      syncJob(queryClient, jobId!, job);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

/** Rearranges the meeting's recordings; the transcript is re-keyed into the
 * new timeline without a re-transcription. The cache is reordered
 * optimistically and reverted if the server rejects it. */
export function useReorderJobParts(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: string[]) => reorderJobParts(jobId!, orderedIds),
    onMutate: (orderedIds) => {
      // Fire-and-forget: the reorder below must land synchronously so the
      // optimistic update batches with the drag-state cleanup, otherwise the
      // old order flashes for a frame on drop.
      void queryClient.cancelQueries({ queryKey: ['job', jobId] });
      const previous = queryClient.getQueryData<Job>(['job', jobId]);
      queryClient.setQueryData<Job>(['job', jobId], (old) => {
        if (!old) return old;
        const byId = new Map(old.audios.map((audio) => [audio.id, audio]));
        const audios = orderedIds
          .map((id) => byId.get(id))
          .filter((a): a is Job['audios'][number] => Boolean(a));
        if (audios.length !== old.audios.length) return old;
        return { ...old, audios };
      });
      return { previous };
    },
    onError: (_err, _orderedIds, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['job', jobId], context.previous);
      }
    },
    onSuccess: (job) => {
      syncJob(queryClient, jobId!, job);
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
    refetchInterval: (query) => pollUntilDone(query.state.data?.status, Boolean(query.state.error)),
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
    mutationFn: ({ transcript, change }: { transcript: Transcript; change?: TranscriptChange }) =>
      saveTranscript(jobId!, transcript, change),
    onSuccess: (job) => syncJob(queryClient, jobId!, job),
  });
}

/** Replaces the job's user-added notes and syncs them back into the cache. */
export function useSaveNotes(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (notes: TranscriptNote[]) => saveNotes(jobId!, notes),
    onSuccess: (job) => syncJob(queryClient, jobId!, job),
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
    onSuccess: (job) => syncJob(queryClient, jobId!, job),
  });
}

/** Persists speaker name overrides and syncs them back into the job cache. */
export function useSaveSpeakerNames(jobId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (speakerNames: Record<string, string>) => saveSpeakerNames(jobId!, speakerNames),
    onSuccess: (job) => syncJob(queryClient, jobId!, job),
  });
}

export type { Job };
