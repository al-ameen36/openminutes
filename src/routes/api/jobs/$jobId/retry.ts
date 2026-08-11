import { createFileRoute } from '@tanstack/react-router'

import { getJob, retryJob, toPublicJob } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId/retry')({
  server: {
    handlers: {
      POST: async ({ params }) => {
        const job = getJob(params.jobId)
        if (!job) {
          return Response.json(
            {
              error: {
                code: 'not_found',
                message:
                  'This job no longer exists. Restart the app to try again.',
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
