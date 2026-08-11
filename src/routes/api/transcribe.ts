import { createFileRoute } from '@tanstack/react-router'
import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { ALLOWED_AUDIO_EXTENSIONS } from '~/shared/types'
import { createJob, runJob } from '~/server/jobs'

export const Route = createFileRoute('/api/transcribe')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let form: FormData
        try {
          form = await request.formData()
        } catch {
          return jsonError(400, 'invalid_form', 'Could not read the upload.')
        }

        const file = form.get('audio')
        if (!(file instanceof File)) {
          return jsonError(400, 'missing_file', 'No audio file was provided.')
        }
        if (file.size === 0) {
          return jsonError(400, 'empty_file', 'The audio file is empty.')
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          return jsonError(
            413,
            'file_too_large',
            `Audio files must be smaller than ${formatBytes(MAX_UPLOAD_BYTES)}.`,
          )
        }

        const ext = extensionOf(file.name)
        if (!isAllowed(ext)) {
          return jsonError(
            415,
            'unsupported_type',
            `"${file.name}" is not a supported audio format. Supported: wav, mp3, m4a, aac, ogg, flac, mp4, amr.`,
          )
        }

        const job = createJob({
          filename: file.name,
          size: file.size,
          mimeType: file.type || null,
          extension: ext,
        })

        const workDir = join(tmpdir(), 'openminutes')
        await mkdir(workDir, { recursive: true })
        const filePath = join(workDir, `${job.id}${ext}`)
        await pipeline(
          Readable.fromWeb(file.stream() as never),
          createWriteStream(filePath),
        )

        job.audio.filePath = filePath
        void runJob(job.id)

        return Response.json({ jobId: job.id })
      },
    },
  },
})

const MAX_UPLOAD_BYTES = 900 * 1024 * 1024 // Speechmatics caps direct uploads at 1 GB.

function extensionOf(name: string): string {
  return extname(name).toLowerCase()
}

function isAllowed(ext: string): boolean {
  return (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(0)} GB`
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

function jsonError(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status })
}
