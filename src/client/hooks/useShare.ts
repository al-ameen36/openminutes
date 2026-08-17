import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { Job, Transcript, TranscriptChange, TranscriptNote } from '~/shared/types';
import { pollUntilDone, withStructuredMinutes } from '~/client/hooks/jobCache';
import {
  fetchStructuredMinutesShared,
  getSharedJob,
  renameJobShared,
  saveNotesShared,
  saveSpeakerNamesShared,
  saveTranscriptShared,
  verifySharePassword,
  type SharedJobResponse,
} from '~/client/lib/api';

export function useSharedJob(shareToken: string) {
  return useQuery({
    queryKey: ['share', shareToken],
    queryFn: () => getSharedJob(shareToken),
    refetchInterval: (query) => {
      // A null job means the link is password-locked; there's nothing to poll.
      if (!query.state.data?.job) return false;
      return pollUntilDone(query.state.data.job.status, Boolean(query.state.error));
    },
  });
}

function setSharedJob(
  queryClient: ReturnType<typeof useQueryClient>,
  shareToken: string,
  job: Job,
) {
  queryClient.setQueryData<SharedJobResponse>(['share', shareToken], (old) =>
    old ? { ...old, job } : old,
  );
}

export function useUnlockShare(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => verifySharePassword(shareToken, password),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['share', shareToken] });
    },
  });
}

export function useSaveTranscriptShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ transcript, change }: { transcript: Transcript; change?: TranscriptChange }) =>
      saveTranscriptShared(shareToken, transcript, change),
    onSuccess: (job) => setSharedJob(queryClient, shareToken, job),
  });
}

export function useRenameShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => renameJobShared(shareToken, title),
    onSuccess: (job) => setSharedJob(queryClient, shareToken, job),
  });
}

/** Replaces the shared workspace's user-added notes. */
export function useSaveNotesShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (notes: TranscriptNote[]) => saveNotesShared(shareToken, notes),
    onSuccess: (job) => setSharedJob(queryClient, shareToken, job),
  });
}

export function useSaveSpeakersShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (speakerNames: Record<string, string>) =>
      saveSpeakerNamesShared(shareToken, speakerNames),
    onSuccess: (job) => setSharedJob(queryClient, shareToken, job),
  });
}

export function useGenerateStructuredMinutesShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (regenerate: boolean) => fetchStructuredMinutesShared(shareToken, { regenerate }),
    onSuccess: (minutes) => {
      queryClient.setQueryData<SharedJobResponse>(['share', shareToken], (old) => {
        if (!old?.job) return old;
        return { ...old, job: withStructuredMinutes(old.job, minutes) };
      });
    },
  });
}
