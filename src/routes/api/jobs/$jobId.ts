import { createFileRoute } from '@tanstack/react-router'

import type { Transcript } from '~/shared/types'
import { requireAuth } from '~/server/auth'
import { getJob, toPublicJob, updateJobTitle, updateJobTranscript, updateSpeakerNames } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const denied = requireAuth(request)
        if (denied) return denied

        const job = getJob(params.jobId)
        if (!job) {
          return notFound()
        }
        return Response.json(toPublicJob(job))
      },
      PATCH: async ({ params, request }) => {
        const denied = requireAuth(request)
        if (denied) return denied

        if (!getJob(params.jobId)) {
          return notFound()
        }

        let body: {
          transcript?: Transcript
          title?: string
          speakerNames?: Record<string, string>
        }
        try {
          body = (await request.json()) as {
            transcript?: Transcript
            title?: string
            speakerNames?: Record<string, string>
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

        // Validate the entire body up front so a bad request can never leave a
        // partially-applied mutation (e.g. a title persisted when the
        // accompanying transcript is rejected).
        let title: string | null = null
        if (typeof body.title === 'string') {
          const trimmed = body.title.trim()
          if (!trimmed || trimmed.length > 120) {
            return Response.json(
              {
                error: {
                  code: 'invalid_body',
                  message: 'Title must be 1–120 characters.',
                },
              },
              { status: 400 },
            )
          }
          title = trimmed
        }

        if (body.speakerNames != null) {
          if (
            typeof body.speakerNames !== 'object' ||
            Array.isArray(body.speakerNames)
          ) {
            return Response.json(
              {
                error: {
                  code: 'invalid_body',
                  message: 'speakerNames must be an object of label to name.',
                },
              },
              { status: 400 },
            )
          }
          for (const [label, name] of Object.entries(body.speakerNames)) {
            if (typeof label !== 'string' || typeof name !== 'string') {
              return Response.json(
                {
                  error: {
                    code: 'invalid_body',
                    message: 'speakerNames must map labels to name strings.',
                  },
                },
                { status: 400 },
              )
            }
          }
        }

        if (body.transcript != null) {
          if (getJob(params.jobId)?.status !== 'completed') {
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
          if (!body.transcript || !Array.isArray(body.transcript.segments)) {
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
        }

        let updated = false
        if (title !== null && updateJobTitle(params.jobId, title)) updated = true
        if (body.speakerNames != null) {
          if (updateSpeakerNames(params.jobId, body.speakerNames)) updated = true
        }
        if (
          body.transcript != null &&
          updateJobTranscript(params.jobId, body.transcript)
        ) {
          updated = true
        }

        if (!updated) {
          return Response.json(
            {
              error: {
                code: 'invalid_body',
                message: 'No valid fields provided (title or transcript).',
              },
            },
            { status: 400 },
          )
        }

        const updatedJob = getJob(params.jobId)
        if (!updatedJob) {
          return notFound()
        }
        return Response.json(toPublicJob(updatedJob))
      },
    },
  },
})

function notFound() {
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
