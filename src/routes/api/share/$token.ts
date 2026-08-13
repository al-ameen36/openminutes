import { createFileRoute } from '@tanstack/react-router'

import type { Transcript } from '~/shared/types'
import { getJobByShareToken, toPublicJob, type StoredJob } from '~/server/jobs'
import { generateTemplateMinutes, patchJob } from '~/server/jobActions'
import { requireShareWrite } from '~/server/share'

export const Route = createFileRoute('/api/share/$token')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const job = getJobByShareToken(params.token)
        if (!job) return shareNotFound()

        return Response.json({
          job: toPublicJob(job),
          requiresPassword: job.sharePasswordHash !== null,
        })
      },
      PATCH: async ({ params, request }) => {
        return handleWrite(params.token, request, async (job) => {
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
          const result = patchJob(job, body)
          return result.ok ? Response.json(result.value) : result.response
        })
      },
      POST: async ({ params, request }) => {
        return handleWrite(params.token, request, async (job) => {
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

          let body: { template?: string }
          try {
            body = (await request.json()) as { template?: string }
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

          const result = await generateTemplateMinutes(
            job,
            body.template ?? 'formal',
          )
          return result.ok ? Response.json(result.value) : result.response
        })
      },
    },
  },
})

/** Resolves the job for a share token, gates writes, and runs the handler. */
async function handleWrite(
  token: string,
  request: Request,
  run: (job: StoredJob) => Promise<Response>,
): Promise<Response> {
  const job = getJobByShareToken(token)
  if (!job) return shareNotFound()

  const denied = await requireShareWrite(request, job)
  if (denied) return denied

  return run(job)
}

function shareNotFound() {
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