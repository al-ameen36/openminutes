import { randomUUID } from 'node:crypto'
import { rm, stat, unlink } from 'node:fs/promises'
import { dirname, extname } from 'node:path'

import type { AudioMeta, Job } from '~/shared/types'
import { config } from './config'
import { enhanceAudio } from './enhance'
import {
  transcriptionService,
} from './transcription'
import {
  TranscriptionFailedError,
  TranscriptionUnavailableError,
} from './transcription/speechmatics'

type CleanedAudio = {
  filePath: string
  filename: string
  size: number
}

type StoredJob = Omit<Job, 'cleanedAudio'> & {
  audio: AudioMeta & { filePath: string }
  cleanedAudio: CleanedAudio | null
}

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
    cleanedAudio: null,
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

/** Removes a stale cleaned-audio file (e.g. from a previous attempt). */
async function clearCleanedAudio(job: StoredJob): Promise<void> {
  const cleaned = job.cleanedAudio
  if (!cleaned) return
  await rm(cleaned.filePath, { force: true }).catch(() => {})
  await rm(dirname(cleaned.filePath), { recursive: true, force: true }).catch(
    () => {},
  )
  job.cleanedAudio = null
}

function cleanedFilename(filename: string): string {
  const ext = extname(filename).toLowerCase()
  const base = ext ? filename.slice(0, -ext.length) : filename
  // Keep the name safe for a Content-Disposition header.
  const safe = base.replace(/["\r\n;]/g, '_')
  return `${safe}-cleaned.wav`
}

export async function runJob(id: string): Promise<void> {
  const job = getJob(id)
  if (!job) return

  patch(id, { status: 'transcribing', error: null })
  try {
    let audioPath = job.audio.filePath
    if (config.enhancement.enabled) {
      await clearCleanedAudio(job)
      patch(id, { status: 'cleaning', error: null })
      try {
        const enhancedPath = await enhanceAudio(job.audio.filePath)
        audioPath = enhancedPath
        const { size } = await stat(enhancedPath)
        patch(id, {
          cleanedAudio: {
            filePath: enhancedPath,
            filename: cleanedFilename(job.audio.filename),
            size,
          },
        })
      } catch (err) {
        // Cleaning is best-effort — transcribe the raw upload instead.
        console.error(`[enhance] job ${id}: falling back to raw audio`, err)
      }
      patch(id, { status: 'transcribing' })
    }

    const enhanced = audioPath !== job.audio.filePath
    const result = await transcriptionService.transcribe({
      filePath: audioPath,
      filename: enhanced ? cleanedFilename(job.audio.filename) : job.audio.filename,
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
    // The raw audio file is no longer needed once we have a transcript, but
    // the cleaned file is kept so users can download it.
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
    // Nothing will ever retry a non-retryable failure — drop the audio files.
    if (unavailable) {
      await unlink(job.audio.filePath).catch(() => {})
      await clearCleanedAudio(job)
    }
  }
}

export function canRetry(job: Pick<Job, 'status' | 'error'>): boolean {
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
  return { ...job, audio, cleanedAudio: Boolean(job.cleanedAudio) }
}
