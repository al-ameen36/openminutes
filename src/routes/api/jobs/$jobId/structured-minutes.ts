import { createFileRoute } from '@tanstack/react-router'

import { requireAuth } from '~/server/auth'
import { getJob } from '~/server/jobs'
import { structuredMinutesForJob } from '~/server/jobActions'

export const Route = createFileRoute('/api/jobs/$jobId/structured-minutes')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const denied = requireAuth(request)
        if (denied) return denied

        const job = getJob(params.jobId)
        if (!job) {
          return Response.json(
            {
              error: {
                code: 'not_found',
                message: 'This job no longer exists. It may have expired or been removed.',
              },
            },
            { status: 404 },
          )
        }

        let regenerate = false
        try {
          const body = (await request.json()) as { regenerate?: boolean }
          regenerate = body?.regenerate === true
        } catch {
          // Empty body means "give me the stored result if there is one".
        }

        const result = await structuredMinutesForJob(job, regenerate)
        return result.ok ? Response.json(result.value) : result.response
      },
    },
  },
})