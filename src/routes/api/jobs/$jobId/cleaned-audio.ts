import { createFileRoute } from '@tanstack/react-router'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

import { getJob } from '~/server/jobs'

export const Route = createFileRoute('/api/jobs/$jobId/cleaned-audio')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const job = getJob(params.jobId)
        const cleaned = job?.cleanedAudio
        if (!cleaned) return notFound()

        let size: number
        try {
          size = (await stat(cleaned.filePath)).size
        } catch {
          return notFound()
        }

        const stream = createReadStream(cleaned.filePath)
        return new Response(stream as unknown as BodyInit, {
          headers: {
            'Content-Type': 'audio/wav',
            'Content-Length': String(size),
            'Content-Disposition': `attachment; filename="${cleaned.filename}"`,
          },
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
        message: 'No cleaned audio is available for this job.',
      },
    },
    { status: 404 },
  )
}
