import { createFileRoute } from '@tanstack/react-router'

import { requireAuth } from '~/server/auth'
import { listJobs } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const denied = requireAuth(request)
        if (denied) return denied

        return Response.json({ jobs: listJobs() })
      },
    },
  },
})