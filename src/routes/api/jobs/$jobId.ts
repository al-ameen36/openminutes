import { createFileRoute } from '@tanstack/react-router'

import type { Transcript } from '~/shared/types'
import { getJob, toPublicJob, updateJobTranscript } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const job = getJob(params.jobId)
        if (!job) {
          return notFound()
        }
        return Response.json(toPublicJob(job))
      },
      PATCH: async ({ params, request }) => {
        const job = getJob(params.jobId)
        if (!job) {
          return notFound()
        }
        if (job.status !== 'completed') {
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

        let body: { transcript?: Transcript }
        try {
          body = (await request.json()) as { transcript?: Transcript }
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

        const transcript = body.transcript
        if (!transcript || !Array.isArray(transcript.segments)) {
          return Response.json(
            {
              error: {
                code: 'invalid_body',
                message: 'The request must include a transcript with segments.',
              },
            },
            { status: 400 },
          )
        }

        if (!updateJobTranscript(params.jobId, transcript)) {
          return notFound()
        }
        return Response.json(toPublicJob(job))
      },
    },
  },
})

function notFound() {
  return Response.json(
    {
      error: {
        code: 'not_found',
        message: 'This job no longer exists. Restart the app to try again.',
      },
    },
    { status: 404 },
  )
}
