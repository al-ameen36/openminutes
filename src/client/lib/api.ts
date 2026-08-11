import type { Job, Transcript } from '~/shared/types'

export class ApiError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

async function readError(res: Response): Promise<never> {
  let body: { error?: { code?: string; message?: string } } | null = null
  try {
    body = await res.json()
  } catch {
    // fall through to a generic message
  }
  throw new ApiError(
    body?.error?.code ?? 'request_failed',
    body?.error?.message ?? `The server responded with ${res.status}.`,
  )
}

export type ServerConfig = {
  /** Whether the server runs DeepFilterNet cleaning on uploads. */
  audioEnhance: boolean
}

export async function getServerConfig(): Promise<ServerConfig> {
  const res = await fetch('/api/config')
  if (!res.ok) await readError(res)
  return (await res.json()) as ServerConfig
}

export type UploadProgress = {
  loaded: number
  /** Bytes to upload; null when the browser can't report a total. */
  total: number | null
}

export async function createTranscription(
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<{ jobId: string }> {
  const form = new FormData()
  form.append('audio', file, file.name)

  const res = await fetchWithProgress('/api/transcribe', form, onProgress)
  if (!res.ok) await readError(res)
  const data = (await res.json()) as { jobId?: string }
  if (!data.jobId) throw new ApiError('missing_job', 'No job was returned.')
  return { jobId: data.jobId }
}

export async function getJob(jobId: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`)
  if (!res.ok) await readError(res)
  return (await res.json()) as Job
}

export async function retryTranscription(jobId: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
  })
  if (!res.ok) await readError(res)
  return (await res.json()) as Job
}

export async function saveTranscript(
  jobId: string,
  transcript: Transcript,
): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript }),
  })
  if (!res.ok) await readError(res)
  return (await res.json()) as Job
}

/**
 * fetch() + FormData gives no upload progress, so use XHR for the one
 * request where progress matters (the initial upload).
 */
function fetchWithProgress(
  url: string,
  body: FormData,
  onProgress?: (progress: UploadProgress) => void,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable) {
        onProgress({ loaded: e.loaded, total: e.total })
      }
    }
    xhr.onload = () => {
      resolve(
        new Response(JSON.stringify(xhr.response ?? null), {
          status: xhr.status,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
    xhr.onerror = () => reject(new ApiError('network', 'Could not reach the server.'))
    xhr.onabort = () => reject(new ApiError('aborted', 'The upload was cancelled.'))
    xhr.send(body)
  })
}
