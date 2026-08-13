import { createFileRoute } from '@tanstack/react-router'
import { createWriteStream } from 'node:fs'
import { mkdir, stat, unlink } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { ALLOWED_AUDIO_EXTENSIONS, SUPPORTED_AUDIO_LABEL } from '~/shared/types'
import { authenticate } from '~/server/auth'
import { config } from '~/server/config'
import { createJob, markDirty, runJob } from '~/server/jobs'

export const Route = createFileRoute('/api/transcribe')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticate(request)
        if (auth instanceof Response) return auth

        const filename = request.headers.get('x-openminutes-filename')
        if (!filename) {
          return jsonError(400, 'missing_name', 'No filename was provided.')
        }
        const ext = extensionOf(filename)
        if (!isAllowed(ext)) {
          return jsonError(
            415,
            'unsupported_type',
            `"${filename}" is not a supported audio format. Supported: ${SUPPORTED_AUDIO_LABEL}.`,
          )
        }

        // Reject oversized uploads from the Content-Length before we start
        // streaming, so a huge body is never buffered.
        const lengthHeader = request.headers.get('content-length')
        const declaredSize =
          lengthHeader == null ? null : Number(lengthHeader)
        if (declaredSize === 0) {
          return jsonError(400, 'empty_file', 'The audio file is empty.')
        }
        if (
          declaredSize != null &&
          Number.isFinite(declaredSize) &&
          declaredSize > config.uploads.maxBytes
        ) {
          return jsonError(
            413,
            'file_too_large',
            `Audio files must be smaller than ${formatBytes(config.uploads.maxBytes)}.`,
          )
        }
        if (!request.body) {
          return jsonError(400, 'empty_file', 'The audio file is empty.')
        }

        const job = createJob({
          ownerId: auth.id,
          filename,
          size: declaredSize ?? 0,
          mimeType: null,
          extension: ext,
        })

        const workDir = config.storage.dir
        await mkdir(workDir, { recursive: true })
        const filePath = join(workDir, `${job.id}${ext}`)
        try {
          await pipeline(
            Readable.fromWeb(request.body as never),
            createWriteStream(filePath),
          )
        } catch (err) {
          console.error(`[upload] job ${job.id}: failed to write upload`, err)
          await unlink(filePath).catch(() => {})
          return jsonError(500, 'write_failed', 'Could not save the upload.')
        }

        job.audio.filePath = filePath
        if (!declaredSize) {
          job.audio.size = (await stat(filePath)).size
        }
        markDirty()

        void runJob(job.id)

        return Response.json({ jobId: job.id })
      },
    },
  },
})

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