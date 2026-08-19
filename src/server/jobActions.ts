import type { MeetingMinutes, Transcript, TranscriptChange, TranscriptNote } from '~/shared/types';
import { AiUnconfiguredError, generateMinutes, generateStructuredMinutes } from './llm';
import { listAiTemplates } from './templates';
import { apiError, notTranscribed } from './http';
import { chargeAiRun, refundAiRun } from './billing';
import {
  audioDisplayName,
  toPublicJob,
  updateJobNotes,
  updateJobTitle,
  updateSpeakerNames,
  updateJobTranscript,
  updateStructuredMinutes,
  type PublicJob,
  type PublicJobOptions,
  type StoredJob,
} from './jobs';

export type ActionResult<T> = { ok: true; value: T } | { ok: false; response: Response };

/** Body accepted by the owner and shared PATCH handlers. */
export type PatchBody = {
  transcript?: Transcript;
  /** The exact word change behind `transcript`, recorded on the edit history. */
  transcriptChange?: TranscriptChange;
  title?: string;
  speakerNames?: Record<string, string>;
  /** Full replacement list of user-added notes. */
  notes?: TranscriptNote[];
};

/** Normalized fields after validation (title trimmed, only valid keys kept). */
export type PatchChanges = {
  title?: string;
  speakerNames?: Record<string, string>;
  transcript?: Transcript;
  transcriptChange?: TranscriptChange;
  notes?: TranscriptNote[];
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
        response: apiError(400, 'invalid_body', 'The title must be between 1 and 120 characters.'),
      };
    }
    changes.title = trimmed;
  }

  if (body.speakerNames != null) {
    if (typeof body.speakerNames !== 'object' || Array.isArray(body.speakerNames)) {
      return {
        ok: false,
        response: apiError(400, 'invalid_body', 'speakerNames must be an object of label to name.'),
      };
    }
    for (const [label, name] of Object.entries(body.speakerNames)) {
      if (typeof label !== 'string' || typeof name !== 'string') {
        return {
          ok: false,
          response: apiError(400, 'invalid_body', 'speakerNames must map labels to name strings.'),
        };
      }
    }
    changes.speakerNames = body.speakerNames;
  }

  if (body.transcript != null) {
    if (!body.transcript || !Array.isArray(body.transcript.segments)) {
      return {
        ok: false,
        response: apiError(
          400,
          'invalid_body',
          'The request must include a transcript with segments.',
        ),
      };
    }
    changes.transcript = body.transcript;
  }

  if (body.transcriptChange != null) {
    const change = body.transcriptChange;
    if (
      !Array.isArray(change.covered) ||
      !Array.isArray(change.before) ||
      typeof change.after !== 'string' ||
      change.covered.length === 0
    ) {
      return {
        ok: false,
        response: apiError(
          400,
          'invalid_body',
          'transcriptChange must include a non-empty covered range, the replaced words, and the replacement text.',
        ),
      };
    }
    changes.transcriptChange = change;
  }

  if (body.notes != null) {
    if (!Array.isArray(body.notes)) {
      return {
        ok: false,
        response: apiError(400, 'invalid_body', 'notes must be an array of notes.'),
      };
    }
    for (const note of body.notes) {
      if (
        !note ||
        typeof note !== 'object' ||
        typeof note.id !== 'string' ||
        !Number.isInteger(note.paraId) ||
        note.paraId < 0 ||
        typeof note.text !== 'string' ||
        !note.text.trim() ||
        (note.by != null && typeof note.by !== 'string') ||
        typeof note.at !== 'string'
      ) {
        return {
          ok: false,
          response: apiError(
            400,
            'invalid_body',
            'Each note needs an id, a paragraph id, text, and a timestamp.',
          ),
        };
      }
    }
    changes.notes = body.notes;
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
  options: PublicJobOptions = {},
): ActionResult<PublicJob> {
  const validated = validatePatch(body);
  if (!validated.ok) return validated;

  if (
    (validated.value.transcript != null || validated.value.notes != null) &&
    job.status !== 'completed'
  ) {
    return {
      ok: false,
      response: notTranscribed(),
    };
  }

  const { title, speakerNames, transcript, transcriptChange, notes } = validated.value;
  let updated = false;
  if (title !== undefined && updateJobTitle(job.id, title)) updated = true;
  if (speakerNames !== undefined) {
    if (updateSpeakerNames(job.id, speakerNames)) updated = true;
  }
  if (
    transcript !== undefined &&
    updateJobTranscript(job.id, transcript, editedBy, transcriptChange)
  ) {
    updated = true;
  }
  if (notes !== undefined && updateJobNotes(job.id, notes)) updated = true;

  if (!updated) {
    return {
      ok: false,
      response: apiError(400, 'invalid_body', 'No valid fields provided (title or transcript).'),
    };
  }

  return { ok: true, value: toPublicJob(job, options) };
}

/** Generates template-based AI minutes for a completed job. */
export async function generateTemplateMinutes(
  job: StoredJob,
  templateId: string,
): Promise<ActionResult<{ template: string; content: string; model: string }>> {
  if (!listAiTemplates().some((t) => t.id === templateId)) {
    return {
      ok: false,
      response: apiError(
        404,
        'template_not_found',
        `No template named "${templateId}" is available for LLM minutes.`,
      ),
    };
  }

  if (job.status !== 'completed' || !job.transcript) {
    return {
      ok: false,
      response: notTranscribed(),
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
        response: apiError(
          404,
          'template_not_found',
          `No template named "${templateId}" is available for LLM minutes.`,
        ),
      };
    }
    return { ok: true, value: { template: templateId, ...result } };
  } catch (err) {
    if (err instanceof AiUnconfiguredError) {
      return {
        ok: false,
        response: apiError(
          503,
          'ai_unconfigured',
          'LLM minutes are not available right now. Please try again later.',
        ),
      };
    }
    if (err instanceof Error) {
      return {
        ok: false,
        response: apiError(502, 'ai_failed', err.message),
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
      response: notTranscribed(),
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
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('[structured-minutes] generation failed:', error);
    return {
      ok: false,
      response: apiError(502, 'ai_failed', error.message),
    };
  }
}

/**
 * The shared fresh-structured-minutes flow: a stored result is served without
 * charging, otherwise the run is billed to `payerId` up front and refunded when
 * generation fails. Used by the owner and shared-workspace routes.
 *
 * The refund runs in a finally block so it fires even when structuredMinutesForJob
 * throws unexpectedly (non-Error values, runtime bugs, etc.), preventing a
 * stranded debit from ever reaching the user's balance.
 */
export async function runStructuredMinutes(input: {
  job: StoredJob;
  regenerate: boolean;
  payerId: string;
  persist?: (minutes: MeetingMinutes) => Promise<void> | void;
}): Promise<Response> {
  if (!input.regenerate && input.job.structuredMinutes) {
    return Response.json(input.job.structuredMinutes);
  }

  const charge = await chargeAiRun(input.payerId, input.job.id);
  if (!charge.ok) return charge.response;

  let result: ActionResult<MeetingMinutes>;
  try {
    result = await structuredMinutesForJob(input.job, input.regenerate, input.persist);
  } catch (err) {
    await refundAiRun(charge.ownerId, charge.reference);
    throw err;
  }
  if (!result.ok) await refundAiRun(charge.ownerId, charge.reference);
  return result.ok ? Response.json(result.value) : result.response;
}
