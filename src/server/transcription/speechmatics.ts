import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Writable } from 'node:stream'
import { ReadableStream } from 'node:stream/web'
import { randomUUID } from 'node:crypto'
import { Agent, fetch } from 'undici'

import type { TranscriptSegment, TranscriptWord } from '~/shared/types'
import type { TranscriptionInput, TranscriptionOutput } from './types'
import { config } from '~/server/config'

const REGIONS: Record<string, string> = {
  eu1: 'https://eu1.asr.api.speechmatics.com/v2',
  us1: 'https://us1.asr.api.speechmatics.com/v2',
  au1: 'https://au1.asr.api.speechmatics.com/v2',
}

/**
 * A dedicated agent for outbound Speechmatics calls. The default global
 * dispatcher gives each address only ~250ms to connect (Happy Eyeballs),
 * which is too tight on slow networks and gives up entirely when IPv6 is
 * unreachable, surfacing as a bare "fetch failed". Forcing IPv4 with a
 * generous connect timeout keeps uploads working on networks like that.
 */
const dispatcher = new Agent({
  connect: { family: 4, timeout: 30_000 },
})

/** The service is not configured / cannot accept work. Not retryable. */
export class TranscriptionUnavailableError extends Error {
  readonly code = 'transcription_unavailable'
  readonly retryable = false
  constructor(message: string) {
    super(message)
    this.name = 'TranscriptionUnavailableError'
  }
}

/** The provider rejected or failed the job. Retryable. */
export class TranscriptionFailedError extends Error {
  readonly code: string
  readonly retryable = true
  constructor(message: string, code = 'transcription_failed') {
    super(message)
    this.name = 'TranscriptionFailedError'
    this.code = code
  }
}

type SpeechmaticsResult = {
  type?: string
  start_time?: number
  end_time?: number
  is_eos?: boolean
  alternatives?: { content?: string; confidence?: number; speaker?: string }[]
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Keeps untrusted filenames from corrupting the multipart header. */
function sanitizeFilename(name: string): string {
  return name.replace(/["\\\r\n]/g, '_').slice(0, 200)
}

/**
 * The json-v2 transcript is a flat stream of `word` and `punctuation`
 * items (no sentence-level `transcript` entries). Group words into segments,
 * splitting on speaker changes and end-of-sentence markers. Punctuation is
 * stored on its word (never glued into its text) so corrections can replace
 * words without eating commas and periods. Exported for unit tests.
 */
export function normaliseSegments(
  results: SpeechmaticsResult[],
): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  let current: (TranscriptSegment & { finished?: boolean }) | null = null

  for (const r of results) {
    const content = (r.alternatives?.[0]?.content ?? '').trim()
    if (!content) continue

    if (r.type === 'word') {
      // The speaker label lives inside the first alternative (S1, S2, …
      // or UU when unknown), not on the result item itself.
      const speaker = r.alternatives?.[0]?.speaker ?? null
      const startMs = Math.round((r.start_time ?? 0) * 1000)
      const endMs = Math.round((r.end_time ?? 0) * 1000)
      const word: TranscriptWord = {
        text: content,
        confidence: r.alternatives?.[0]?.confidence ?? null,
        punctuation: null,
      }

      if (!current || current.finished || current.speaker !== speaker) {
        current = {
          startMs,
          endMs,
          speaker,
          text: content,
          words: [word],
          finished: false,
        }
        segments.push(current)
      } else {
        current.text += ` ${content}`
        current.endMs = endMs
        current.words.push(word)
      }
    } else if (r.type === 'punctuation' && current) {
      current.text += content
      const last = current.words[current.words.length - 1]
      if (last) last.punctuation = (last.punctuation ?? '') + content
      if (r.is_eos) current.finished = true
    }
  }

  return segments
    .filter((s) => s.text.length > 0)
    .map((segment) => {
      const clean = segment as TranscriptSegment & { finished?: boolean }
      return {
        startMs: clean.startMs,
        endMs: clean.endMs,
        speaker: clean.speaker,
        text: clean.text,
        words: clean.words,
      }
    })
}

/**
 * Transcribes audio with the Speechmatics Batch API (v2).
 *
 * Flow: submit a job with the audio file, poll its status until `done`,
 * fetch the `json-v2` transcript and normalise it into segments.
 * The API key is only ever used server-side.
 */
export class SpeechmaticsService {
  readonly id = 'speechmatics'

  private get apiKey() {
    return config.speechmatics.apiKey
  }
  private get baseUrl() {
    return (
      config.speechmatics.baseUrl ||
      REGIONS[config.speechmatics.region] ||
      REGIONS.eu1
    )
  }
  private get model() {
    return config.speechmatics.model
  }
  private get language() {
    return config.speechmatics.language
  }

  async transcribe(input: TranscriptionInput): Promise<TranscriptionOutput> {
    if (!this.apiKey) {
      throw new TranscriptionUnavailableError(
        'Speechmatics is not configured. Set SPEECHMATICS_API_KEY in the server environment, then retry this job.',
      )
    }

    const jobId = await this.submitJob(input)
    await this.waitUntilDone(jobId)
    return await this.fetchTranscript(jobId)
  }

  private async submitJob(input: TranscriptionInput): Promise<string> {
    const config = JSON.stringify({
      type: 'transcription',
      transcription_config: {
        language: this.language,
        model: this.model,
        diarization: 'speaker',
      },
    })

    const boundary = `----openminutes-${randomUUID()}`
    const res = await fetch(`${this.baseUrl}/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: this.multipartBody(input, config, boundary),
      duplex: 'half',
      dispatcher,
    })

    if (res.status === 401 || res.status === 403) {
      throw new TranscriptionUnavailableError(
        'Speechmatics rejected the API key. Check SPEECHMATICS_API_KEY and try again.',
      )
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new TranscriptionFailedError(
        `Speechmatics could not accept the audio (${res.status}).${detail ? ` ${detail.slice(0, 240)}` : ''}`,
        'speechmatics_reject',
      )
    }

    const data = (await res.json()) as { id?: string }
    if (!data.id) {
      throw new TranscriptionFailedError(
        'Speechmatics did not return a job id.',
        'speechmatics_reject',
      )
    }
    return data.id
  }

  private async waitUntilDone(jobId: string): Promise<void> {
    const deadline = Date.now() + config.speechmatics.pollTimeoutMs
    for (;;) {
      if (Date.now() > deadline) {
        throw new TranscriptionFailedError(
          'Speechmatics took longer than the configured timeout to transcribe the audio.',
          'speechmatics_timeout',
        )
      }
      const res = await fetch(`${this.baseUrl}/jobs/${jobId}`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        dispatcher,
      })
      if (!res.ok) {
        throw new TranscriptionFailedError(
          `Lost contact with Speechmatics while tracking the job (${res.status}).`,
          'speechmatics_status',
        )
      }
      const payload = (await res.json()) as {
        job?: { status?: string; errors?: { message?: string }[] }
      }
      const job = payload.job ?? {}
      if (job.status === 'done') return
      if (job.status === 'rejected') {
        const reasons = (job.errors ?? [])
          .map((e) => e.message)
          .filter(Boolean)
          .join('; ')
        throw new TranscriptionFailedError(
          reasons
            ? `Speechmatics could not transcribe the audio: ${reasons}`
            : 'Speechmatics rejected the transcription job.',
          'speechmatics_rejected',
        )
      }
      if (job.status === 'expired' || job.status === 'deleted') {
        throw new TranscriptionFailedError(
          'The Speechmatics job was removed before transcription finished.',
          'speechmatics_expired',
        )
      }
      await sleep(2000)
    }
  }

  private async fetchTranscript(jobId: string): Promise<TranscriptionOutput> {
    const res = await fetch(
      `${this.baseUrl}/jobs/${jobId}/transcript?format=json-v2`,
      {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        dispatcher,
      },
    )
    if (!res.ok) {
      throw new TranscriptionFailedError(
        `Could not retrieve the transcript from Speechmatics (${res.status}).`,
        'speechmatics_transcript',
      )
    }
    const data = (await res.json()) as {
      metadata?: { transcription_config?: { language?: string } }
      results?: SpeechmaticsResult[]
    }

    const segments = this.normalise(data.results ?? [])
    const lastEndMs = (data.results ?? []).reduce(
      (max, r) => Math.max(max, (r.end_time ?? 0) * 1000),
      0,
    )

    return {
      durationMs: lastEndMs > 0 ? Math.round(lastEndMs) : null,
      language: data.metadata?.transcription_config?.language ?? null,
      segments,
      source: 'speechmatics',
    }
  }

  /** @see normaliseSegments */
  private normalise(results: SpeechmaticsResult[]): TranscriptSegment[] {
    return normaliseSegments(results)
  }

  /**
   * Streams a multipart/form-data body from disk instead of buffering the
   * whole audio file in memory, so large recordings are handled gracefully.
   */
  private multipartBody(
    input: TranscriptionInput,
    configJson: string,
    boundary: string,
  ): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder()
    const intro =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="config"\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${configJson}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="data_file"; filename="${sanitizeFilename(input.filename)}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`
    const outro = `\r\n--${boundary}--\r\n`

    return new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          controller.enqueue(encoder.encode(intro))
          await pipeline(
            createReadStream(input.filePath),
            new Writable({
              write(chunk, _enc, cb) {
                controller.enqueue(
                  chunk instanceof Uint8Array
                    ? chunk
                    : new Uint8Array(chunk),
                )
                cb()
              },
            }),
          )
          controller.enqueue(encoder.encode(outro))
        } catch (err) {
          controller.error(err)
        } finally {
          controller.close()
        }
      },
    })
  }
}
