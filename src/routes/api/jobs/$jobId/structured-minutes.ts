import { createFileRoute } from '@tanstack/react-router'

import { requireAuth } from '~/server/auth'
import {
  getJob,
  updateStructuredMinutes,
} from '~/server/jobs'
import { generateStructuredMinutes } from '~/server/llm'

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

        if (job.status !== 'completed' || !job.transcript) {
          return Response.json(
            {
              error: {
                code: 'not_transcribed',
                message: 'This job has not finished transcribing yet.',
              },
            },
            { status: 409 },
          )
        }

        let regenerate = false
        try {
          const body = (await request.json()) as { regenerate?: boolean }
          regenerate = body?.regenerate === true
        } catch {
          // Empty body means "give me the stored result if there is one".
        }

        if (job.structuredMinutes && !regenerate) {
          return Response.json(job.structuredMinutes)
        }

        try {
          const minutes = await generateStructuredMinutes({
            title: job.title ?? job.audio.filename,
            transcript: job.transcript,
            speakerNames: job.speakerNames,
          })
          updateStructuredMinutes(job.id, minutes)
          return Response.json(minutes)
        } catch (err) {
          if (err instanceof Error) {
            console.error('[structured-minutes] generation failed:', err)
            return Response.json(
              {
                error: { code: 'ai_failed', message: err.message },
              },
              { status: 502 },
            )
          }
          throw err
        }
      },
    },
  },
})