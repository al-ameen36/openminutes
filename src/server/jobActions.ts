import type { MeetingMinutes, Transcript } from '~/shared/types';
import { AiUnconfiguredError, generateMinutes, generateStructuredMinutes } from './llm';
import { listAiTemplates } from './templates';
import {
  audioDisplayName,
  toPublicJob,
  updateJobTitle,
  updateSpeakerNames,
  updateJobTranscript,
  updateStructuredMinutes,
  type PublicJob,
  type StoredJob,
} from './jobs';

export type ActionResult<T> = { ok: true; value: T } | { ok: false; response: Response };

function errResponse(code: string, message: string, status: number): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** Body accepted by the owner and shared PATCH handlers. */
type PatchBody = {
  transcript?: Transcript;
  title?: string;
  speakerNames?: Record<string, string>;
};

/** Normalized fields after validation (title trimmed, only valid keys kept). */
export type PatchChanges = {
  title?: string;
  speakerNames?: Record<string, string>;
  transcript?: Transcript;
};

/**
 * Validates a patch body without touching storage, so owner routes and the
 * Supabase share path (which writes through SQL) share the same rules.
 */
export function validatePatch(
  body: PatchBody,
): { ok: true; value: PatchChanges } | { ok: false; response: Response } {
  const changes: PatchChanges = {};

  if (typeof body.title === 'string') {
    const trimmed = body.title.trim();
    if (!trimmed || trimmed.length > 120) {
      return {
        ok: false,
        response: errResponse('invalid_body', 'Title must be 1–120 characters.', 400),
      };
    }
    changes.title = trimmed;
  }

  if (body.speakerNames != null) {
    if (typeof body.speakerNames !== 'object' || Array.isArray(body.speakerNames)) {
      return {
        ok: false,
        response: errResponse(
          'invalid_body',
          'speakerNames must be an object of label to name.',
          400,
        ),
      };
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
        };
      }
    }
    changes.speakerNames = body.speakerNames;
  }

  if (body.transcript != null) {
    if (!body.transcript || !Array.isArray(body.transcript.segments)) {
      return {
        ok: false,
        response: errResponse(
          'invalid_body',
          'The request must include a transcript with segments.',
          400,
        ),
      };
    }
    changes.transcript = body.transcript;
  }

  return { ok: true, value: changes };
}

/**
 * Validates and applies a patch (title / transcript / speaker names) to a job.
 * Returns an error Response when the body is invalid; the job is never left in
 * a partially-applied state. `editedBy` (the account email, or null) records
 * who corrected the transcript, when a transcript is part of the patch.
 */
export function patchJob(
  job: StoredJob,
  body: PatchBody,
  editedBy?: string | null,
): ActionResult<PublicJob> {
  const validated = validatePatch(body);
  if (!validated.ok) return validated;

  if (validated.value.transcript != null && job.status !== 'completed') {
    return {
      ok: false,
      response: errResponse('not_transcribed', 'This job has not finished transcribing yet.', 409),
    };
  }

  const { title, speakerNames, transcript } = validated.value;
  let updated = false;
  if (title !== undefined && updateJobTitle(job.id, title)) updated = true;
  if (speakerNames !== undefined) {
    if (updateSpeakerNames(job.id, speakerNames)) updated = true;
  }
  if (transcript !== undefined && updateJobTranscript(job.id, transcript, editedBy)) {
    updated = true;
  }

  if (!updated) {
    return {
      ok: false,
      response: errResponse('invalid_body', 'No valid fields provided (title or transcript).', 400),
    };
  }

  return { ok: true, value: toPublicJob(job) };
}

/** Generates template-based AI minutes for a completed job. */
export async function generateTemplateMinutes(
  job: StoredJob,
  templateId: string,
): Promise<ActionResult<{ template: string; content: string; model: string }>> {
  if (!listAiTemplates().some((t) => t.id === templateId)) {
    return {
      ok: false,
      response: errResponse(
        'template_not_found',
        `No template named "${templateId}" is available for LLM minutes.`,
        404,
      ),
    };
  }

  if (job.status !== 'completed' || !job.transcript) {
    return {
      ok: false,
      response: errResponse('not_transcribed', 'This job has not finished transcribing yet.', 409),
    };
  }

  try {
    const result = await generateMinutes({
      templateId,
      title: job.title ?? audioDisplayName(job),
      transcript: job.transcript,
      speakerNames: job.speakerNames,
    });
    if (!result) {
      return {
        ok: false,
        response: errResponse(
          'template_not_found',
          `No template named "${templateId}" is available for LLM minutes.`,
          404,
        ),
      };
    }
    return { ok: true, value: { template: templateId, ...result } };
  } catch (err) {
    if (err instanceof AiUnconfiguredError) {
      return {
        ok: false,
        response: errResponse(
          'ai_unconfigured',
          'LLM minutes are not configured. Set OPENAI_API_KEY on the server to enable them.',
          503,
        ),
      };
    }
    if (err instanceof Error) {
      return {
        ok: false,
        response: errResponse('ai_failed', err.message, 502),
      };
    }
    throw err;
  }
}

/** Returns persisted structured minutes, generating them when missing/stale.
 * `persist` overrides how new minutes are saved (owner → the job store;
 * Supabase share → the SQL share write). */
export async function structuredMinutesForJob(
  job: StoredJob,
  regenerate: boolean,
  persist: (minutes: MeetingMinutes) => Promise<void> | void = (minutes) => {
    updateStructuredMinutes(job.id, minutes);
  },
): Promise<ActionResult<MeetingMinutes>> {
  if (job.status !== 'completed' || !job.transcript) {
    return {
      ok: false,
      response: errResponse('not_transcribed', 'This job has not finished transcribing yet.', 409),
    };
  }

  if (job.structuredMinutes && !regenerate) {
    return { ok: true, value: job.structuredMinutes };
  }

  try {
    const minutes = await generateStructuredMinutes({
      title: job.title ?? audioDisplayName(job),
      transcript: job.transcript,
      speakerNames: job.speakerNames,
    });
    await persist(minutes);
    return { ok: true, value: minutes };
  } catch (err) {
    if (err instanceof Error) {
      console.error('[structured-minutes] generation failed:', err);
      return {
        ok: false,
        response: errResponse('ai_failed', err.message, 502),
      };
    }
    throw err;
  }
}
