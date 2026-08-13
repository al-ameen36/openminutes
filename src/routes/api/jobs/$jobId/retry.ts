import { createFileRoute } from '@tanstack/react-router'

import { authenticate } from '~/server/auth'
import { getJobForUser, retryJob, toPublicJob } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId/retry')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const auth = await authenticate(request)
        if (auth instanceof Response) return auth

        const job = await getJobForUser(params.jobId, auth.id)
        if (!job) {
          return Response.json(
            {
              error: {
                code: 'not_found',
                message:
                  'This job no longer exists. It may have expired or been removed.',
              },
            },
            { status: 404 },
          )
        }
        const started = await retryJob(job.id)
        if (!started) {
          return Response.json(
            {
              error: {
                code: 'not_retryable',
                message:
                  'This job cannot be retried because the audio file is no longer available.',
              },
            },
            { status: 409 },
          )
        }
        return Response.json(toPublicJob(job))
      },
    },
  },
})
