import type { MeetingMinutes, Transcript } from '~/shared/types'
import { AiUnconfiguredError, generateMinutes, generateStructuredMinutes } from './llm'
import { listAiTemplates } from './templates'
import {
  toPublicJob,
  updateJobTitle,
  updateSpeakerNames,
  updateJobTranscript,
  updateStructuredMinutes,
  type PublicJob,
  type StoredJob,
} from './jobs'

export type ActionResult<T> =
  | { ok: true; value: T }
  | { ok: false; response: Response }

function errResponse(code: string, message: string, status: number): Response {
  return Response.json({ error: { code, message } }, { status })
}

/** Body accepted by the owner and shared PATCH handlers. */
type PatchBody = {
  transcript?: Transcript
  title?: string
  speakerNames?: Record<string, string>
}

/**
 * Validates and applies a patch (title / transcript / speaker names) to a job.
 * Returns an error Response when the body is invalid; the job is never left in
 * a partially-applied state.
 */
export function patchJob(job: StoredJob, body: PatchBody): ActionResult<PublicJob> {
  let title: string | null = null
  if (typeof body.title === 'string') {
    const trimmed = body.title.trim()
    if (!trimmed || trimmed.length > 120) {
      return {
        ok: false,
        response: errResponse(
          'invalid_body',
          'Title must be 1–120 characters.',
          400,
        ),
      }
    }
    title = trimmed
  }

  if (body.speakerNames != null) {
    if (
      typeof body.speakerNames !== 'object' ||
      Array.isArray(body.speakerNames)
    ) {
      return {
        ok: false,
        response: errResponse(
          'invalid_body',
          'speakerNames must be an object of label to name.',
          400,
        ),
      }
    }
    for (const [label, name] of Object.entries(body.speakerNames)) {
      if (typeof label !== 'string' || typeof name !== 'string') {
        return {
          ok: false,
          response: errResponse(
            'invalid_body',
            'speakerNames must map labels to name strings.',
            400,
          ),
        }
      }
    }
  }

  if (body.transcript != null) {
    if (job.status !== 'completed') {
      return {
        ok: false,
        response: errResponse(
          'not_transcribed',
          'This job has not finished transcribing yet.',
          409,
        ),
      }
    }
    if (!body.transcript || !Array.isArray(body.transcript.segments)) {
      return {
        ok: false,
        response: errResponse(
          'invalid_body',
          'The request must include a transcript with segments.',
          400,
        ),
      }
    }
  }

  let updated = false
  if (title !== null && updateJobTitle(job.id, title)) updated = true
  if (body.speakerNames != null) {
    if (updateSpeakerNames(job.id, body.speakerNames)) updated = true
  }
  if (body.transcript != null && updateJobTranscript(job.id, body.transcript)) {
    updated = true
  }

  if (!updated) {
    return {
      ok: false,
      response: errResponse(
        'invalid_body',
        'No valid fields provided (title or transcript).',
        400,
      ),
    }
  }

  return { ok: true, value: toPublicJob(job) }
}

/** Generates template-based AI minutes for a completed job. */
export async function generateTemplateMinutes(
  job: StoredJob,
  templateId: string,
): Promise<
  ActionResult<{ template: string; content: string; model: string }>
> {
  if (!listAiTemplates().some((t) => t.id === templateId)) {
    return {
      ok: false,
      response: errResponse(
        'template_not_found',
        `No template named "${templateId}" is available for LLM minutes.`,
        404,
      ),
    }
  }

  if (job.status !== 'completed' || !job.transcript) {
    return {
      ok: false,
      response: errResponse(
        'not_transcribed',
        'This job has not finished transcribing yet.',
        409,
      ),
    }
  }

  try {
    const result = await generateMinutes({
      templateId,
      title: job.title ?? job.audio.filename,
      transcript: job.transcript,
      speakerNames: job.speakerNames,
    })
    if (!result) {
      return {
        ok: false,
        response: errResponse(
          'template_not_found',
          `No template named "${templateId}" is available for LLM minutes.`,
          404,
        ),
      }
    }
    return { ok: true, value: { template: templateId, ...result } }
  } catch (err) {
    if (err instanceof AiUnconfiguredError) {
      return {
        ok: false,
        response: errResponse(
          'ai_unconfigured',
          'LLM minutes are not configured. Set OPENAI_API_KEY on the server to enable them.',
          503,
        ),
      }
    }
    if (err instanceof Error) {
      return {
        ok: false,
        response: errResponse('ai_failed', err.message, 502),
      }
    }
    throw err
  }
}

/** Returns persisted structured minutes, generating them when missing/stale. */
export async function structuredMinutesForJob(
  job: StoredJob,
  regenerate: boolean,
): Promise<ActionResult<MeetingMinutes>> {
  if (job.status !== 'completed' || !job.transcript) {
    return {
      ok: false,
      response: errResponse(
        'not_transcribed',
        'This job has not finished transcribing yet.',
        409,
      ),
    }
  }

  if (job.structuredMinutes && !regenerate) {
    return { ok: true, value: job.structuredMinutes }
  }

  try {
    const minutes = await generateStructuredMinutes({
      title: job.title ?? job.audio.filename,
      transcript: job.transcript,
      speakerNames: job.speakerNames,
    })
    updateStructuredMinutes(job.id, minutes)
    return { ok: true, value: minutes }
  } catch (err) {
    if (err instanceof Error) {
      console.error('[structured-minutes] generation failed:', err)
      return {
        ok: false,
        response: errResponse('ai_failed', err.message, 502),
      }
    }
    throw err
  }
}