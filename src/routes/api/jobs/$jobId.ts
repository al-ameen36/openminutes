import { createFileRoute } from '@tanstack/react-router'

import { getJob, toPublicJob } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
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
        return Response.json(toPublicJob(job))
      },
    },
  },
})
