import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

import type { Job } from '~/shared/types'
import { getJob, retryTranscription } from '~/client/lib/api'

export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: ['job', jobId],
    queryFn: () => getJob(jobId!),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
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

export type { Job }
