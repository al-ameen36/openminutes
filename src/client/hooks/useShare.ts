import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { Job, Transcript } from '~/shared/types';
import {
  fetchStructuredMinutesShared,
  generateAiMinutesShared,
  getSharePassword,
  getSharedJob,
  renameJobShared,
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
      if (query.state.error) return false;
      const status = query.state.data?.job.status;
      if (status === 'completed' || status === 'failed') return false;
      return 1500;
    },
  });
}

/** True when the current session may edit a shared workspace. */
export function sharedCanEdit(
  job: Job | null | undefined,
  requiresPassword: boolean,
  shareToken: string,
): boolean {
  if (!job) return false;
  if (job.status !== 'completed') return false;
  return !requiresPassword || Boolean(getSharePassword(shareToken));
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
    mutationFn: (transcript: Transcript) => saveTranscriptShared(shareToken, transcript),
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

export function useSaveSpeakersShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (speakerNames: Record<string, string>) =>
      saveSpeakerNamesShared(shareToken, speakerNames),
    onSuccess: (job) => setSharedJob(queryClient, shareToken, job),
  });
}

export function useGenerateAiMinutesShared(shareToken: string) {
  return useMutation({
    mutationFn: (template: string) => generateAiMinutesShared(shareToken, template),
  });
}

export function useGenerateStructuredMinutesShared(shareToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (regenerate: boolean) => fetchStructuredMinutesShared(shareToken, { regenerate }),
    onSuccess: (minutes) => {
      queryClient.setQueryData<SharedJobResponse>(['share', shareToken], (old) =>
        old
          ? {
              ...old,
              job: {
                ...old.job,
                structuredMinutes: minutes,
                structuredMinutesStale: false,
              },
            }
          : old,
      );
    },
  });
}
