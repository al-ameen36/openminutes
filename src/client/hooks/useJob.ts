import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

import type { Job, Transcript } from '~/shared/types'
import { getJob, retryTranscription, saveTranscript } from '~/client/lib/api'

export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: ['job', jobId],
    queryFn: () => getJob(jobId!),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      // A failed lookup (e.g. a 404 for a job that no longer exists) should
      // not keep polling forever — nothing will change server-side.
      if (query.state.error) return false
      const status = query.state.data?.status
      if (status === 'completed' || status === 'failed') return false
      return 1500
    },
  })
}

export function useRetryJob(jobId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => retryTranscription(jobId!),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['job', jobId] }),
  })
}

/** Persists a corrected transcript and syncs it back into the job cache. */
export function useSaveTranscript(jobId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (transcript: Transcript) => saveTranscript(jobId!, transcript),
    onSuccess: (job) => queryClient.setQueryData(['job', jobId], job),
  })
}

export type { Job }
