import {
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { extname } from 'node:path'

import type { AudioMeta, Job, JobSummary } from '~/shared/types'
import { transcriptionService } from './transcription'
import {
  TranscriptionFailedError,
  TranscriptionUnavailableError,
} from './transcription/speechmatics'
import { toSpeechWav, AudioConvertError } from './convert'
import { config } from './config'
import {
  loadJobsOnBoot,
  queueSave,
  persistNowSync,
  sweepOrphans,
} from './store'

export type StoredJob = Job & { audio: AudioMeta & { filePath: string } }

const jobs = new Map<string, StoredJob>()
const SWEEP_INTERVAL_MS = 60 * 60 * 1000

const jobsSnapshot = () => [...jobs.values()]

for (const restored of loadJobsOnBoot()) {
  if (!isStoredJob(restored)) continue
  // A job that was mid-flight when the server died can never finish; make it
  // retryable so the audio file that's still on disk can be re-fed.
  if (restored.status === 'queued' || restored.status === 'transcribing') {
    restored.status = 'failed'
    restored.error = {
      code: 'interrupted',
      message:
        'The server restarted while this job was processing. You can retry it.',
      retryable: true,
    }
    restored.updatedAt = new Date().toISOString()
  }
  // Ensure fields exist for jobs persisted before the rename/speaker features.
  if (restored.title === undefined) restored.title = null
  if (restored.speakerNames === undefined) restored.speakerNames = {}
  if (restored.structuredMinutes === undefined) {
    restored.structuredMinutes = null
    restored.structuredMinutesStale = false
  }
  if (restored.shareToken === undefined || restored.sharePasswordHash === undefined) {
    restored.shareToken = null
    restored.sharePasswordHash = null
  }
  if (restored.ownerId === undefined) restored.ownerId = null
  jobs.set(restored.id, restored)
}

void sweepAll()
setInterval(() => void sweepAll().catch(() => {}), SWEEP_INTERVAL_MS)
process.on('exit', () => persistNowSync(jobsSnapshot))

function isStoredJob(value: unknown): value is StoredJob {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<StoredJob>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.audio?.filePath === 'string'
  )
}

async function sweepAll(): Promise<void> {
  const now = Date.now()
  for (const [id, job] of jobs) {
    const stamped = Date.parse(job.updatedAt)
    const age = Number.isFinite(stamped) ? now - stamped : Infinity
    if (age > config.jobs.ttlMs) {
      if (job.audio.filePath) await unlink(job.audio.filePath).catch(() => {})
      jobs.delete(id)
      queueSave(jobsSnapshot)
    }
  }
  await sweepOrphans(sweepKeepFiles())
}

function sweepKeepFiles(): Set<string> {
  const keep = new Set<string>()
  for (const job of jobs.values()) {
    if (job.audio.filePath) keep.add(job.audio.filePath)
  }
  return keep
}

/** Persists any in-memory job change that didn't go through createJob/patch. */
export function markDirty(): void {
  queueSave(jobsSnapshot)
}

export function createJob(input: {
  ownerId: string | null
  filename: string
  size: number
  mimeType: string | null
  extension: string
}): StoredJob {
  const now = new Date().toISOString()
  const job: StoredJob = {
    id: randomUUID(),
    ownerId: input.ownerId,
    title: null,
    speakerNames: {},
    status: 'queued',
    structuredMinutes: null,
    structuredMinutesStale: false,
    shareToken: null,
    sharePasswordHash: null,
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
  queueSave(jobsSnapshot)
  return job
}

export function getJob(id: string): StoredJob | null {
  return jobs.get(id) ?? null
}

/**
 * Read of a job that is only allowed when it belongs to the signed-in account.
 * Other users' jobs look identical to jobs that don't exist (404), so nothing
 * leaks. Both `id` and `ownerId` null match legacy guest-mode records.
 */
export function getJobForUser(id: string, ownerId: string | null): StoredJob | null {
  const job = jobs.get(id) ?? null
  if (!job) return null
  return job.ownerId === ownerId ? job : null
}

/** Looks a job up by its share token, or null when no job shares that token. */
export function getJobByShareToken(token: string): StoredJob | null {
  if (!token) return null
  const provided = Buffer.from(token)
  for (const job of jobs.values()) {
    if (!job.shareToken) continue
    const expected = Buffer.from(job.shareToken)
    if (
      expected.length === provided.length &&
      timingSafeEqual(expected, provided)
    ) {
      return job
    }
  }
  return null
}

/** Enables/disables link sharing and updates the share password (null = none). */
export function setShareConfig(
  id: string,
  opts: { enabled: boolean; password: string | null },
): { shareToken: string | null } | null {
  const job = jobs.get(id)
  if (!job) return null
  if (!opts.enabled) {
    job.shareToken = null
    job.sharePasswordHash = null
  } else {
    if (!job.shareToken) job.shareToken = randomBytes(24).toString('hex')
    job.sharePasswordHash = opts.password
      ? hashSharePassword(opts.password)
      : null
  }
  job.updatedAt = new Date().toISOString()
  queueSave(jobsSnapshot)
  return { shareToken: job.shareToken }
}

function hashSharePassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 32).toString('hex')
  return `${salt}:${hash}`
}

/** Constant-time check of a candidate password against a stored share hash. */
export function sharePasswordMatches(
  stored: string,
  password: string,
): boolean {
  const separator = stored.indexOf(':')
  if (separator === -1) return false
  const salt = stored.slice(0, separator)
  const expected = Buffer.from(stored.slice(separator + 1), 'hex')
  const candidate = scryptSync(password, salt, 32)
  return (
    expected.length === candidate.length && timingSafeEqual(expected, candidate)
  )
}

/** Deletes a job and unlinks its audio file if present. */
export async function deleteJob(id: string): Promise<boolean> {
  const job = jobs.get(id)
  if (!job) return false
  if (job.audio.filePath) {
    await unlink(job.audio.filePath).catch(() => {})
  }
  jobs.delete(id)
  queueSave(jobsSnapshot)
  return true
}

/** The signing-in account's jobs (newest first) as lightweight summaries. */
export function listJobs(ownerId: string | null): JobSummary[] {
  return [...jobs.values()]
    .filter((job) => job.ownerId === ownerId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map((job) => ({
      id: job.id,
      title: job.title,
      status: job.status,
      filename: job.audio.filename,
      size: job.audio.size,
      durationMs: job.audio.durationMs,
      language: job.transcript?.language ?? null,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    }))
}

/** Replaces the transcript of a completed job (used for user corrections). */
export function updateJobTranscript(
  id: string,
  transcript: Job['transcript'],
): boolean {
  const job = jobs.get(id)
  if (!job || job.status !== 'completed' || !transcript) return false
  job.transcript = transcript
  // A corrected transcript invalidates whatever structured minutes exist.
  if (job.structuredMinutes) job.structuredMinutesStale = true
  job.updatedAt = new Date().toISOString()
  queueSave(jobsSnapshot)
  return true
}

/** Stores freshly generated structured minutes for a job. */
export function updateStructuredMinutes(
  id: string,
  minutes: NonNullable<Job['structuredMinutes']>,
): boolean {
  const job = jobs.get(id)
  if (!job) return false
  job.structuredMinutes = minutes
  job.structuredMinutesStale = false
  job.updatedAt = new Date().toISOString()
  queueSave(jobsSnapshot)
  return true
}

/** Updates the job's title (allowed at any status). */
export function updateJobTitle(
  id: string,
  title: string,
): boolean {
  const job = jobs.get(id)
  if (!job) return false
  const trimmed = title.trim()
  if (!trimmed) return false
  job.title = trimmed
  job.updatedAt = new Date().toISOString()
  queueSave(jobsSnapshot)
  return true
}

/** Merges user-assigned speaker names into the job (allowed at any status). */
export function updateSpeakerNames(
  id: string,
  names: Record<string, string>,
): boolean {
  const job = jobs.get(id)
  if (!job) return false
  let changed = false
  for (const [label, raw] of Object.entries(names)) {
    const name = raw.trim()
    if (!label || !name) continue
    if (job.speakerNames[label] !== name) {
      job.speakerNames[label] = name
      changed = true
    }
  }
  if (!changed) return false
  job.updatedAt = new Date().toISOString()
  queueSave(jobsSnapshot)
  return true
}

function patch(id: string, update: Partial<StoredJob>) {
  const job = jobs.get(id)
  if (!job) return
  Object.assign(job, update, { updatedAt: new Date().toISOString() })
  queueSave(jobsSnapshot)
}

function wavFilename(filename: string): string {
  const ext = extname(filename)
  return ext ? `${filename.slice(0, -ext.length)}.wav` : `${filename}.wav`
}

export async function runJob(id: string): Promise<void> {
  const job = getJob(id)
  if (!job) return

  patch(id, { status: 'transcribing', error: null })
  let wavPath: string | null = null
  try {
    try {
      wavPath = await toSpeechWav(job.audio.filePath)
    } catch (err) {
      if (err instanceof AudioConvertError && err.notFound) {
        console.error(`[convert] job ${id}: ffmpeg unavailable — sending the raw upload`, err)
      } else {
        // ffmpeg ran but couldn't decode the file, so it isn't playable audio.
        throw err
      }
    }

    const result = await transcriptionService.transcribe({
      filePath: wavPath ?? job.audio.filePath,
      filename: wavPath ? wavFilename(job.audio.filename) : job.audio.filename,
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
    // A file ffmpeg can't decode is not playable audio; nothing will ever fix
    // it, so drop the file and mark it non-retryable.
    const invalidAudio = error instanceof AudioConvertError
    const unavailable = error instanceof TranscriptionUnavailableError
    patch(id, {
      status: 'failed',
      error: {
        code: invalidAudio
          ? 'invalid_audio'
          : unavailable
            ? 'transcription_unavailable'
            : error instanceof TranscriptionFailedError
              ? error.code
              : 'transcription_failed',
        message: invalidAudio
          ? 'The file does not appear to be playable audio. Please upload a recording in a supported format.'
          : error.message,
        retryable: !invalidAudio,
      },
    })
    if (invalidAudio) {
      await unlink(job.audio.filePath).catch(() => {})
    }
  } finally {
    if (wavPath) await unlink(wavPath).catch(() => {})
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

/** Owner id never leaves the server: the same shape is served to owners and
 * over share links, so it must not leak the account that owns the workspace. */
export type PublicJob = Omit<Job, 'audio' | 'sharePasswordHash' | 'ownerId'> & {
  audio: AudioMeta
  /** True when link sharing is enabled for this job. */
  shareEnabled: boolean
  /** True when the share link is gated behind a password. */
  shareRequiresPassword: boolean
}

export function toPublicJob(job: StoredJob): PublicJob {
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    speakerNames: job.speakerNames,
    transcript: job.transcript,
    structuredMinutes: job.structuredMinutes,
    structuredMinutesStale: job.structuredMinutesStale,
    shareToken: job.shareToken,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    audio: {
      filename: job.audio.filename,
      size: job.audio.size,
      mimeType: job.audio.mimeType,
      durationMs: job.audio.durationMs,
    },
    shareEnabled: job.shareToken !== null,
    shareRequiresPassword: job.sharePasswordHash !== null,
  }
}