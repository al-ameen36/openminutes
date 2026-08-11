export type TranscriptSegment = {
  startMs: number
  endMs: number
  speaker: string | null
  text: string
}

export type Transcript = {
  id: string
  language: string | null
  durationMs: number | null
  segments: TranscriptSegment[]
  source: string
  createdAt: string
}

export type JobStatus = 'queued' | 'transcribing' | 'completed' | 'failed'

export type JobError = {
  code: string
  message: string
  retryable: boolean
}

export type AudioMeta = {
  filename: string
  size: number
  mimeType: string | null
  durationMs: number | null
}

export type Job = {
  id: string
  status: JobStatus
  progress: number | null
  audio: AudioMeta
  transcript: Transcript | null
  error: JobError | null
  createdAt: string
  updatedAt: string
}

export const ALLOWED_AUDIO_EXTENSIONS = [
  '.wav',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
  '.mp4',
  '.amr',
] as const

export type AllowedExtension = (typeof ALLOWED_AUDIO_EXTENSIONS)[number]
