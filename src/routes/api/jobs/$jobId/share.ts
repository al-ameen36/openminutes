import { createFileRoute } from '@tanstack/react-router'

import { requireAuth } from '~/server/auth'
import { getJob, setShareConfig } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId/share')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const denied = requireAuth(request)
        if (denied) return denied

        const job = getJob(params.jobId)
        if (!job) return notFound()

        let body: { enabled?: boolean; password?: string | null }
        try {
          body = (await request.json()) as {
            enabled?: boolean
            password?: string | null
          }
        } catch {
          return Response.json(
            {
              error: {
                code: 'invalid_body',
                message: 'Could not read the request body.',
              },
            },
            { status: 400 },
          )
        }

        const enabled = body.enabled === true
        let password: string | null = null
        if (body.password != null) {
          if (typeof body.password !== 'string') {
            return Response.json(
              {
                error: {
                  code: 'invalid_body',
                  message: 'Share password must be a string.',
                },
              },
              { status: 400 },
            )
          }
          const trimmed = body.password.trim()
          if (!trimmed) {
            return Response.json(
              {
                error: {
                  code: 'invalid_body',
                  message: 'Share password must not be empty.',
                },
              },
              { status: 400 },
            )
          }
          if (trimmed.length > 200) {
            return Response.json(
              {
                error: {
                  code: 'invalid_body',
                  message: 'Share password must be 200 characters or fewer.',
                },
              },
              { status: 400 },
            )
          }
          password = trimmed
        }

        const result = setShareConfig(params.jobId, { enabled, password })
        if (!result) return notFound()

        const updated = getJob(params.jobId)
        return Response.json({
          shareToken: result.shareToken,
          shareEnabled: result.shareToken !== null,
          shareRequiresPassword: updated?.sharePasswordHash != null,
        })
      },
    },
  },
})

function notFound() {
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