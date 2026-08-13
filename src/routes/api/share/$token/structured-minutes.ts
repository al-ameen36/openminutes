import { createFileRoute } from '@tanstack/react-router'

import { getJobByShareToken } from '~/server/jobs'
import { structuredMinutesForJob } from '~/server/jobActions'
import { requireShareWrite } from '~/server/share'

export const Route = createFileRoute('/api/share/$token/structured-minutes')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const job = getJobByShareToken(params.token)
        if (!job) {
          return Response.json(
            {
              error: {
                code: 'share_not_found',
                message:
                  'This share link is invalid or sharing has been turned off for this workspace.',
              },
            },
            { status: 404 },
          )
        }

        const denied = await requireShareWrite(request, job)
        if (denied) return denied

        let regenerate = false
        try {
          const body = (await request.json()) as { regenerate?: boolean }
          regenerate = body?.regenerate === true
        } catch {
          // Empty body means "give me the stored result if there is one".
        }

        // Read-only viewers may read persisted minutes, but generating fresh
        // ones consumes the LLM, so that write is gated by the password above.
        if (!regenerate && job.structuredMinutes) {
          return Response.json(job.structuredMinutes)
        }

        const result = await structuredMinutesForJob(job, regenerate)
        return result.ok ? Response.json(result.value) : result.response
      },
    },
  },
})