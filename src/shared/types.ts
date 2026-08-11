export type TranscriptWord = {
  text: string
  /** 0..1 as reported by the provider; null when unknown. */
  confidence: number | null
  /** True when a user corrected this word; text is then authoritative. */
  corrected?: boolean
}

export type TranscriptSegment = {
  startMs: number
  endMs: number
  speaker: string | null
  text: string
  words: TranscriptWord[]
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

/** Speechmatics caps direct uploads at 1 GB. */
export const MAX_AUDIO_BYTES = 900 * 1024 * 1024

/** "wav, mp3, m4a, …" derived from ALLOWED_AUDIO_EXTENSIONS. */
export const SUPPORTED_AUDIO_LABEL = ALLOWED_AUDIO_EXTENSIONS.map((e) =>
  e.slice(1),
).join(', ')

/** "WAV · MP3 · M4A · …" for marketing copy. */
export const SUPPORTED_AUDIO_UPPER = ALLOWED_AUDIO_EXTENSIONS.map((e) =>
  e.slice(1).toUpperCase(),
).join(' · ')
