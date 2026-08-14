import { randomUUID } from 'node:crypto';

import type { MeetingPart } from '~/shared/types';

/**
 * A meeting part as persisted/staged on the server. `filePath` is the local
 * copy used for (re)transcription and is never persisted or served; in
 * Supabase mode `storagePath` identifies the retained bucket object used as a
 * fallback source after a cold start.
 */
export type StoredPart = MeetingPart & {
  filePath: string;
  storagePath?: string;
  /** True when the client left the timeline position to the server: the part
   * starts right where the previous section ends, resolved during
   * transcription once each part's real length is known. */
  autoOffset?: boolean;
};

/**
 * Normalizes a stored job's audio into an `audios` array of parts. Handles
 * both the current shape and legacy rows that carried a single `audio` object
 * (pre multi-part meetings), so old jobs/tests keep working after the upgrade.
 */
export function normaliseParts(
  raw: { audios?: unknown; audio?: unknown } | null | undefined,
): StoredPart[] {
  if (!raw || typeof raw !== 'object') return [];
  const input = raw as { audios?: unknown; audio?: unknown };

  if (Array.isArray(input.audios)) {
    return input.audios
      .filter((part): part is Record<string, unknown> => Boolean(part) && typeof part === 'object')
      .map((part) => normalisePart(part));
  }

  const legacy = input.audio as Record<string, unknown> | undefined;
  if (!legacy || typeof legacy !== 'object' || typeof legacy.filename !== 'string') return [];
  return [{ ...normalisePart(legacy), startOffsetMs: 0 }];
}

function normalisePart(part: Record<string, unknown>): StoredPart {
  return {
    id: typeof part.id === 'string' && part.id ? part.id : randomUUID(),
    filename: typeof part.filename === 'string' ? part.filename : '',
    size: typeof part.size === 'number' ? part.size : 0,
    mimeType: part.mimeType == null ? null : String(part.mimeType),
    durationMs: typeof part.durationMs === 'number' ? part.durationMs : null,
    startOffsetMs: typeof part.startOffsetMs === 'number' ? part.startOffsetMs : 0,
    filePath: typeof part.filePath === 'string' ? part.filePath : '',
    storagePath: typeof part.storagePath === 'string' ? part.storagePath : undefined,
    autoOffset: part.autoOffset === true ? true : undefined,
  };
}

/** The client-visible shape of a part: never exposes local paths. */
export function toPublicPart(part: StoredPart): MeetingPart {
  return {
    id: part.id,
    filename: part.filename,
    size: part.size,
    mimeType: part.mimeType,
    durationMs: part.durationMs,
    startOffsetMs: part.startOffsetMs,
  };
}

/** Whether a value looks like a stored job/meeting (has parts to transcribe). */
export function isStoredJob(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { audios?: unknown; audio?: unknown };
  if (Array.isArray(candidate.audios)) return candidate.audios.length > 0;
  const legacy = candidate.audio as Record<string, unknown> | undefined;
  return Boolean(legacy && typeof legacy === 'object' && typeof legacy.filename === 'string');
}
