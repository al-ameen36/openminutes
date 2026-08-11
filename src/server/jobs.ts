import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'

import type { AudioMeta, Job } from '~/shared/types'
import {
  transcriptionService,
} from './transcription'
import {
  TranscriptionFailedError,
  TranscriptionUnavailableError,
} from './transcription/speechmatics'

type StoredJob = Job & { audio: AudioMeta & { filePath: string } }

const jobs = new Map<string, StoredJob>()

export function createJob(input: {
  filename: string
  size: number
  mimeType: string | null
  extension: string
}): StoredJob {
  const now = new Date().toISOString()
  const job: StoredJob = {
    id: randomUUID(),
    status: 'queued',
    audio: {
      ...input,
      durationMs: null,
      filePath: '',
    },
    transcript: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  }
  jobs.set(job.id, job)
  return job
}

export function getJob(id: string): StoredJob | null {
  return jobs.get(id) ?? null
}

/** Replaces the transcript of a completed job (used for user corrections). */
export function updateJobTranscript(
  id: string,
  transcript: Job['transcript'],
): boolean {
  const job = jobs.get(id)
  if (!job || job.status !== 'completed' || !transcript) return false
  job.transcript = transcript
  job.updatedAt = new Date().toISOString()
  return true
}

function patch(id: string, update: Partial<StoredJob>) {
  const job = jobs.get(id)
  if (!job) return
  Object.assign(job, update, { updatedAt: new Date().toISOString() })
}

export async function runJob(id: string): Promise<void> {
  const job = getJob(id)
  if (!job) return

  patch(id, { status: 'transcribing', error: null })
  try {
    const result = await transcriptionService.transcribe({
      filePath: job.audio.filePath,
      filename: job.audio.filename,
      mimeType: job.audio.mimeType,
    })

    patch(id, {
      status: 'completed',
      transcript: {
        id: job.id,
        language: result.language,
        durationMs: result.durationMs,
        segments: result.segments,
        source: result.source,
        createdAt: new Date().toISOString(),
      },
      audio: { ...job.audio, durationMs: result.durationMs },
    })
    // The audio file is no longer needed once we have a transcript.
    await unlink(job.audio.filePath).catch(() => {})
  } catch (err) {
    const error = err as Error
    const unavailable = error instanceof TranscriptionUnavailableError
    patch(id, {
      status: 'failed',
      error: {
        code: unavailable
          ? 'transcription_unavailable'
          : error instanceof TranscriptionFailedError
            ? error.code
            : 'transcription_failed',
        message: error.message,
        retryable: unavailable ? false : true,
      },
    })
    // Nothing will ever retry a non-retryable failure — drop the audio file.
    if (unavailable) {
      await unlink(job.audio.filePath).catch(() => {})
    }
  }
}

export function canRetry(job: Job): boolean {
  return job.status === 'failed' && Boolean(job.error?.retryable)
}

export async function retryJob(id: string): Promise<boolean> {
  const job = getJob(id)
  if (!job || !canRetry(job)) return false
  void runJob(id)
  return true
}

export type PublicJob = Omit<Job, 'audio'> & {
  audio: AudioMeta
}

export function toPublicJob(job: StoredJob): PublicJob {
  const { filePath: _filePath, ...audio } = job.audio
  return { ...job, audio }
}
