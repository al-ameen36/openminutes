import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { unlink, mkdir } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { hashSync } from 'bcryptjs';

import type {
  Job,
  JobSummary,
  MeetingPart,
  TranscriptChange,
  TranscriptNote,
  TranscriptSegment,
} from '~/shared/types';
import { meetingDurationMs } from '~/shared/types';
import { transcriptionService } from './transcription';
import {
  TranscriptionFailedError,
  TranscriptionUnavailableError,
} from './transcription/speechmatics';
import { readWavInfo, AudioConvertError, overlapMessage } from './convert';
import { mergeParts, probeDurationMs } from './merge';
import { isStoredJob, normaliseParts, toPublicPart, type StoredPart } from './audioParts';
import { config, supabaseMode } from './config';
import { debitUsage, hasCredits } from './billing';
import { loadJobsOnBoot, queueSave, persistNowSync, sweepOrphans } from './store';
import {
  deleteAudioObject,
  deleteOwnedJob,
  downloadAudioObjectToFile,
  failStaleJobs,
  getOwnedJob,
  getSharedJob,
  listOwnedJobs,
  pruneExpiredJobs,
  sharedJobFromRpc,
  upsertOwnedJob,
} from './supabaseStore';

export type StoredJob = Omit<Job, 'audios'> & { audios: StoredPart[] };

const jobs = new Map<string, StoredJob>();
/** Jobs currently inside `runJob`, so a second trigger for the same id is a
 * no-op instead of a second Speechmatics submission and charge. */
const runningJobs = new Set<string>();
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const PERSIST_DEBOUNCE_MS = 500;

const jobsSnapshot = () => [...jobs.values()];

// --- Durable persistence, selected by mode ---------------------------------
// Local mode: debounced atomic write of the whole set to jobs.json.
// Supabase mode: debounced upsert of the *dirtied* jobs into the `jobs` table,
// acting as each job's owner (RLS). The Map stays the hot-path cache so the
// transcription pipeline is unchanged; Supabase is durable. Only jobs touched
// locally since the last flush are written — a cold isolate holding a stale
// copy must never overwrite a fresher row (e.g. a newer share password) that
// another process already wrote.
let flushTimer: NodeJS.Timeout | null = null;
const pendingUpserts = new Set<string>();

function scheduleSupabaseFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    const due = [...pendingUpserts];
    pendingUpserts.clear();
    for (const id of due) {
      const job = jobs.get(id);
      if (!job) continue;
      const ok = await upsertOwnedJob(job);
      if (!ok) {
        // Transient failure — requeue so the change still lands.
        pendingUpserts.add(id);
      }
    }
    if (pendingUpserts.size > 0) scheduleSupabaseFlush();
  }, PERSIST_DEBOUNCE_MS);
}

/** Persists a change to whatever durable store is active for this mode. */
function persist(id?: string): void {
  if (supabaseMode) {
    if (id) {
      pendingUpserts.add(id);
      scheduleSupabaseFlush();
    }
    return;
  }
  queueSave(jobsSnapshot);
}

if (!supabaseMode) {
  for (const restored of loadJobsOnBoot()) {
    if (!isStoredJob(restored)) continue;
    const job = finalizeRestored(restored as StoredJob);
    jobs.set(job.id, job);
  }
} else {
  // A restart orphans every job that was mid-flight: no process is running it
  // anymore. Fail them so the client's poll stops and the owner can retry. A
  // short grace keeps a zero-downtime deploy (new instance booting while the
  // old one is still running) from killing the old instance's in-flight work.
  const staleCutoff = new Date(Date.now() - config.jobs.staleGraceMs);
  void failStaleJobs(staleCutoff).catch(() => {});
}

void sweepAll();
setInterval(() => void sweepAll().catch(() => {}), SWEEP_INTERVAL_MS);
process.on('exit', () => {
  if (!supabaseMode) persistNowSync(jobsSnapshot);
});

/**
 * Normalizes a job restored from durable storage: mid-flight jobs can never
 * finish (the audio is gone), and older snapshots may predate newer fields or
 * still carry the legacy single `audio` shape.
 */
function finalizeRestored(restored: StoredJob): StoredJob {
  const job = { ...restored, audios: normaliseParts(restored) };
  if (job.status === 'queued' || job.status === 'transcribing') {
    job.status = 'failed';
    job.error = {
      code: 'interrupted',
      message: 'The server restarted while this job was processing. You can retry it.',
      retryable: true,
    };
    job.updatedAt = new Date().toISOString();
  }
  if (job.title === undefined) job.title = null;
  if (job.speakerNames === undefined) job.speakerNames = {};
  if (job.structuredMinutes === undefined) {
    job.structuredMinutes = null;
    job.structuredMinutesStale = false;
  }
  if (job.originalTranscript === undefined) job.originalTranscript = null;
  if (job.transcriptEdits === undefined) job.transcriptEdits = [];
  if (job.notes === undefined) job.notes = [];
  if (job.shareToken === undefined || job.sharePasswordHash === undefined) {
    job.shareToken = null;
    job.sharePasswordHash = null;
  }
  if (job.ownerId === undefined) job.ownerId = null;
  return job;
}

/** Expires TTL-aged jobs, prunes their durable rows/objects, and reclaims
 * orphaned staging files. Exported for unit tests. */
export async function sweepAll(): Promise<void> {
  // Expired jobs are dropped from the working set in both modes so the Map
  // (and the retained audio files) stay bounded. In local mode the prune is
  // also persisted; Supabase rows are pruned from the table here too, and the
  // staged audio files on disk are reclaimed in both modes.
  const now = Date.now();
  for (const [id, job] of jobs) {
    // A job inside runJob must not be pruned from under its transcription: the
    // run would still finish and charge the owner for work the app no longer
    // tracks.
    if (runningJobs.has(id)) continue;
    const stamped = Date.parse(job.updatedAt);
    const age = Number.isFinite(stamped) ? now - stamped : Infinity;
    if (age > config.jobs.ttlMs) {
      for (const part of job.audios) {
        if (part.filePath) await unlink(part.filePath).catch(() => {});
        // Supabase mode retains each part's object in the bucket for
        // re-transcription; drop it with the job or it leaks forever.
        if (part.storagePath) await deleteAudioObject(job.ownerId, part.storagePath);
      }
      jobs.delete(id);
      persist();
    }
  }
  if (supabaseMode) {
    // Rows pruned here stay in the table until TTL is enforced there too —
    // otherwise a share link keeps resolving a workspace that expired here.
    await pruneExpiredJobs(new Date(now - config.jobs.ttlMs));
  }
  await sweepOrphans(sweepKeepFiles());
}

function sweepKeepFiles(): Set<string> {
  const keep = new Set<string>();
  for (const job of jobs.values()) {
    for (const part of job.audios) {
      if (part.filePath) keep.add(part.filePath);
    }
  }
  return keep;
}

/** Creates a meeting/workspace from one or more staged audio parts. Callers
 * stage each part (streamed body in legacy mode, storage download in Supabase
 * mode) and provide its timeline offset; transcription starts separately via
 * `runJob`.
 */
export function createJob(input: {
  ownerId: string | null;
  id?: string;
  parts: StoredPart[];
}): StoredJob {
  if (input.parts.length === 0) {
    throw new Error('A meeting needs at least one audio part.');
  }
  const now = new Date().toISOString();
  const job: StoredJob = {
    id: input.id ?? randomUUID(),
    ownerId: input.ownerId,
    title: null,
    speakerNames: {},
    status: 'queued',
    structuredMinutes: null,
    structuredMinutesStale: false,
    shareToken: null,
    sharePasswordHash: null,
    audios: input.parts.map((part) => ({ ...part })),
    transcript: null,
    originalTranscript: null,
    transcriptEdits: [],
    notes: [],
    error: null,
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(job.id, job);
  persist(job.id);
  // Make the row exist immediately so a view opened right after upload isn't a
  // cache-miss 404 before the debounced flush lands.
  if (supabaseMode && job.ownerId) {
    void upsertOwnedJob(job).catch((err) => {
      console.error(`[jobs] create upsert ${job.id} failed:`, err);
    });
  }
  return job;
}

export function getJob(id: string): StoredJob | null {
  return jobs.get(id) ?? null;
}

/**
 * Read of a job that is only allowed when it belongs to the signed-in account.
 * Other users' jobs look identical to jobs that don't exist (404), so nothing
 * leaks. Both `id` and `ownerId` null match legacy guest-mode records.
 */
export async function getJobForUser(id: string, ownerId: string | null): Promise<StoredJob | null> {
  const cached = jobs.get(id) ?? null;
  if (cached) return cached.ownerId === ownerId ? cached : null;

  // Supabase mode: hydrate from the owner's rows on a cache miss.
  if (!supabaseMode || !ownerId) return null;
  const row = await getOwnedJob(ownerId, id);
  if (!row) return null;
  const job = finalizeRestored(row);
  jobs.set(job.id, job);
  return job;
}

export async function getJobByShareToken(token: string): Promise<StoredJob | null> {
  if (!token) return null;

  // Supabase mode: share rows live in the table and are resolved via the
  // SECURITY DEFINER lookup (a visitor is not the owner, so RLS can't do it).
  if (supabaseMode) {
    const value = await getSharedJob(token);
    return value ? sharedJobFromRpc(value) : null;
  }

  const provided = Buffer.from(token);
  for (const job of jobs.values()) {
    if (!job.shareToken) continue;
    const expected = Buffer.from(job.shareToken);
    if (expected.length === provided.length && timingSafeEqual(expected, provided)) {
      return job;
    }
  }
  return null;
}

/** Enables/disables link sharing and updates the share password (null = none).
 * The durable write is the caller's job: in Supabase mode the route awaits
 * `upsertOwnedJob` on the returned job so a password change lands immediately
 * instead of racing debounced flushes from other instances. */
export function setShareConfig(
  id: string,
  opts: { enabled: boolean; password: string | null },
): { shareToken: string | null; job: StoredJob } | null {
  const job = jobs.get(id);
  if (!job) return null;
  if (!opts.enabled) {
    job.shareToken = null;
    job.sharePasswordHash = null;
  } else {
    if (!job.shareToken) job.shareToken = randomBytes(24).toString('hex');
    job.sharePasswordHash = opts.password ? hashSharePassword(opts.password) : null;
  }
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return { shareToken: job.shareToken, job };
}

function hashSharePassword(password: string): string {
  if (supabaseMode) {
    // bcrypt so the SQL share functions can verify the password in-database.
    // bcryptjs emits the `$2b$` variant, which pgcrypto's crypt() cannot
    // parse (it only understands `$2a$`); both variants carry the same
    // salt+checksum, so only the prefix needs rewriting.
    return bcryptForPgCrypt(hashSync(password, 10));
  }
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

/** Rewrites a `$2b$` bcrypt hash so PostgreSQL's pgcrypto crypt() can verify
 * it (pgcrypto only implements the `$2a$` variant). A `$2a$`/`$2y$` hash is
 * returned untouched. */
export function bcryptForPgCrypt(hash: string): string {
  return hash.startsWith('$2b$') ? `$2a$${hash.slice(4)}` : hash;
}

/** Constant-time check of a candidate password against a stored share hash. */
export function sharePasswordMatches(stored: string, password: string): boolean {
  const separator = stored.indexOf(':');
  if (separator === -1) return false;
  const salt = stored.slice(0, separator);
  const expected = Buffer.from(stored.slice(separator + 1), 'hex');
  const candidate = scryptSync(password, salt, 32);
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
}

/** Deletes a job, its retained audio files and (best-effort) bucket objects. */
export async function deleteJob(id: string): Promise<boolean> {
  const job = jobs.get(id);
  if (!job) return false;
  for (const part of job.audios) {
    if (part.filePath) await unlink(part.filePath).catch(() => {});
    if (part.storagePath) await deleteAudioObject(job.ownerId, part.storagePath);
  }
  jobs.delete(id);
  // Never flush a deleted job back to Supabase (an upsert would resurrect it).
  pendingUpserts.delete(id);
  persist();
  if (supabaseMode && job.ownerId) {
    await deleteOwnedJob(job.ownerId, id);
  }
  return true;
}

export async function listJobs(ownerId: string | null): Promise<JobSummary[]> {
  // Supabase mode: hydrate this owner's rows (RLS) into the working set, then
  // serve from it. Expired rows are pruned for the owner along the way.
  if (supabaseMode && ownerId) {
    const rows = await listOwnedJobs(ownerId);
    for (const row of rows) {
      const job = finalizeRestored(row);
      jobs.set(job.id, job);
    }
  }
  return [...jobs.values()]
    .filter((job) => job.ownerId === ownerId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map(jobSummary);
}

function jobSummary(job: StoredJob): JobSummary {
  const first = job.audios[0];
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    filename: first?.filename ?? '',
    size: job.audios.reduce((sum, part) => sum + part.size, 0),
    durationMs: job.audios.every((part) => part.durationMs != null)
      ? meetingDurationMs(job.audios)
      : null,
    language: job.transcript?.language ?? null,
    parts: job.audios.length,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

const TRANSCRIPT_EDIT_HISTORY_LIMIT = 100;

/** Replaces the transcript of a completed job (used for user corrections),
 * recording who made the change, when, and (when captured) the exact words
 * replaced. The pristine pre-edit transcript is preserved once as
 * `originalTranscript` — lazily on the first edit for jobs completed before
 * capture existed, since the transcript currently on the job is the original
 * if it has never been edited. */
export function updateJobTranscript(
  id: string,
  transcript: Job['transcript'],
  editedBy?: string | null,
  change?: TranscriptChange,
): boolean {
  const job = jobs.get(id);
  if (!job || job.status !== 'completed' || !transcript) return false;
  if (!job.originalTranscript && job.transcript) job.originalTranscript = job.transcript;
  job.transcript = transcript;
  // A corrected transcript invalidates whatever structured minutes exist.
  if (job.structuredMinutes) job.structuredMinutesStale = true;
  const entry: Job['transcriptEdits'][number] = {
    by: editedBy ?? null,
    at: new Date().toISOString(),
  };
  if (change) entry.change = change;
  job.transcriptEdits = [entry, ...(job.transcriptEdits ?? [])].slice(
    0,
    TRANSCRIPT_EDIT_HISTORY_LIMIT,
  );
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return true;
}

/** Replaces the job's user-added notes (allowed at any status; notes only make
 * sense alongside a transcript, so callers guard for `completed`). */
export function updateJobNotes(id: string, notes: TranscriptNote[]): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  job.notes = notes;
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return true;
}

export function updateStructuredMinutes(
  id: string,
  minutes: NonNullable<Job['structuredMinutes']>,
): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  job.structuredMinutes = minutes;
  job.structuredMinutesStale = false;
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return true;
}

/** Updates the job's title (allowed at any status). */
export function updateJobTitle(id: string, title: string): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  const trimmed = title.trim();
  if (!trimmed) return false;
  job.title = trimmed;
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return true;
}

/** Merges user-assigned speaker names into the job (allowed at any status). */
export function updateSpeakerNames(id: string, names: Record<string, string>): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  let changed = false;
  for (const [label, raw] of Object.entries(names)) {
    const name = raw.trim();
    if (!label || !name) continue;
    if (job.speakerNames[label] !== name) {
      job.speakerNames[label] = name;
      changed = true;
    }
  }
  if (!changed) return false;
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return true;
}

function patch(id: string, update: Partial<StoredJob>) {
  const job = jobs.get(id);
  if (!job) return;
  Object.assign(job, update, { updatedAt: new Date().toISOString() });
  persist(job.id);
}

/**
 * Appends new parts to an existing completed meeting and invalidates the
 * transcript, which the caller then regenerates via `runJob`. Returns null
 * when the job is missing or mid-flight.
 */
export function appendJobParts(id: string, parts: StoredPart[]): StoredJob | null {
  const job = jobs.get(id);
  if (!job || job.status !== 'completed') return null;
  job.audios.push(...parts);
  invalidateTranscript(job);
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return job;
}

/**
 * Removes a part from an existing meeting (re-transcription regenerates the
 * timeline). The last remaining part can't be removed — delete the workspace
 * instead. Returns null when the part can't be removed.
 */
export function removeJobPart(id: string, partId: string): StoredJob | null {
  const job = jobs.get(id);
  if (!job || job.status !== 'completed') return null;
  if (job.audios.length <= 1) return null;
  const index = job.audios.findIndex((part) => part.id === partId);
  if (index === -1) return null;
  const [removed] = job.audios.splice(index, 1);
  if (removed.filePath) void unlink(removed.filePath).catch(() => {});
  if (removed.storagePath) void deleteAudioObject(job.ownerId, removed.storagePath);
  invalidateTranscript(job);
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return job;
}

/** A timeline change discards the transcript (and its history — the next
 * transcription produces a fresh original) and stales generated minutes. */
function invalidateTranscript(job: StoredJob): void {
  job.transcript = null;
  job.originalTranscript = null;
  job.transcriptEdits = [];
  job.notes = [];
  if (job.structuredMinutes) job.structuredMinutesStale = true;
  job.status = 'queued';
  job.error = null;
}

/**
 * Rearranges the meeting's recordings into a new timeline order. Parts are
 * laid back-to-back by duration in the new order and the transcript segments
 * are re-keyed into their new time ranges, so the workspace stays correct
 * without a re-transcription. Generated minutes are marked stale. Returns null
 * when the order isn't a permutation of the parts, a part has an unknown
 * duration, or the job can't be reordered.
 */
export function reorderJobParts(id: string, orderedIds: string[]): StoredJob | null {
  const job = jobs.get(id);
  if (!job || job.status !== 'completed') return null;
  if (!Array.isArray(orderedIds) || orderedIds.length !== job.audios.length) return null;
  if (job.audios.some((part) => part.durationMs == null)) return null;

  const byId = new Map(job.audios.map((part) => [part.id, part]));
  const reordered: StoredPart[] = [];
  for (const partId of orderedIds) {
    const part = byId.get(partId);
    if (!part) return null;
    byId.delete(partId);
    reordered.push(part);
  }

  if (reordered.every((part, i) => part.id === job.audios[i].id)) return job;

  const oldAudios = job.audios;
  const audios: StoredPart[] = [];
  let cursor = 0;
  for (const part of reordered) {
    audios.push({ ...part, startOffsetMs: cursor, autoOffset: undefined });
    cursor += part.durationMs ?? 0;
  }

  const transcript = job.transcript ? retimedTranscript(job.transcript, oldAudios, audios) : null;

  job.audios = audios;
  job.transcript = transcript;
  if (job.structuredMinutes) job.structuredMinutesStale = true;
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return job;
}

/**
 * Moves one part to a new start time and shifts every part after it by the
 * same delta, so gaps between recordings are preserved but nothing overlaps.
 * Transcript segments are re-mapped into their new time range and generated
 * minutes are marked stale. The job stays `completed` — nothing is
 * re-transcribed. Returns null when the move is impossible.
 */
export function retimeJobPart(id: string, partId: string, startOffsetMs: number): StoredJob | null {
  const job = jobs.get(id);
  if (!job || job.status !== 'completed') return null;
  if (!Number.isFinite(startOffsetMs) || startOffsetMs < 0) return null;

  const index = job.audios.findIndex((part) => part.id === partId);
  if (index === -1) return null;

  // A part can never start before the previous section ends (or 0 for part 0).
  const prevEnd =
    index === 0 ? 0 : job.audios[index - 1].startOffsetMs + (job.audios[index - 1].durationMs ?? 0);
  if (startOffsetMs < prevEnd) return null;
  const delta = startOffsetMs - job.audios[index].startOffsetMs;

  if (delta === 0) return job;

  const oldAudios = job.audios;
  const audios = oldAudios.map((part, i) => {
    if (i < index) return part;
    const startMs = i === index ? startOffsetMs : part.startOffsetMs + delta;
    return { ...part, startOffsetMs: startMs, autoOffset: undefined };
  });

  const transcript = job.transcript ? retimedTranscript(job.transcript, oldAudios, audios) : null;

  job.audios = audios;
  job.transcript = transcript;
  if (job.structuredMinutes) job.structuredMinutesStale = true;
  job.updatedAt = new Date().toISOString();
  persist(job.id);
  return job;
}

/** Re-keys a transcript's segment timestamps into a shifted set of audio ranges. */
function retimedTranscript(
  transcript: NonNullable<StoredJob['transcript']>,
  oldAudios: StoredPart[],
  newAudios: StoredPart[],
): NonNullable<StoredJob['transcript']> {
  const newStarts = new Map(newAudios.map((part) => [part.id, part.startOffsetMs]));
  const ranges = oldAudios.map((part) => ({
    oldStart: part.startOffsetMs,
    oldEnd: part.startOffsetMs + (part.durationMs ?? 0),
    newStart: newStarts.get(part.id) ?? part.startOffsetMs,
  }));

  const segments = transcript.segments.map((segment) => {
    // Which recording contains this segment's start? Default to the last one
    // when the timestamp falls in a gap (silence between parts).
    const range =
      ranges.find((r) => segment.startMs >= r.oldStart && segment.startMs < r.oldEnd) ??
      ranges.find((r) => r.oldStart > segment.startMs) ??
      ranges[ranges.length - 1];
    const newStartMs = Math.max(
      range.newStart,
      range.newStart + (segment.startMs - range.oldStart),
    );
    const newEndMs = Math.max(newStartMs, newStartMs + (segment.endMs - segment.startMs));
    return { ...segment, startMs: newStartMs, endMs: newEndMs };
  });

  return {
    ...transcript,
    // A reorder can leave segments out of time order; sort so the transcript
    // stays chronological for paragraph rendering and highlighting.
    segments: segments.sort((a, b) => a.startMs - b.startMs),
    durationMs: meetingDurationMs(newAudios) ?? transcript.durationMs,
  };
}

export function audioDisplayName(job: Job): string {
  return job.audios[0]?.filename ?? '';
}

export async function runJob(id: string): Promise<void> {
  // A second trigger while the first is still transcribing would submit a
  // second Speechmatics job and charge twice, so an in-flight run is a no-op.
  if (runningJobs.has(id)) return;
  const job = getJob(id);
  if (!job) return;
  runningJobs.add(id);

  patch(id, {
    status: 'queued',
    error: null,
    transcript: null,
    originalTranscript: null,
    transcriptEdits: [],
    notes: [],
  });
  const cleaned: string[] = [];
  try {
    // Resolve every part's local source, then merge them server-side into a
    // single recording. Speechmatics accepts exactly one data file per job and
    // labels speakers per recording, so concatenating the parts is what keeps
    // one speaker's labels consistent across a multi-part meeting. The merged
    // file is transcribed once; its timestamps are mapped back onto the
    // meeting timeline (explicit offsets keep a gap, overlap is not allowed;
    // auto-placed parts start where the previous section ends).
    const resolved: { part: StoredPart; source: string; durationMs: number | null }[] = [];
    for (const part of job.audios) {
      let source = part.filePath;
      if (!source && part.storagePath) {
        // The restored copy becomes the retained local source (fetchAudioObject
        // sets part.filePath), so it is not pushed to `cleaned` and unlinked.
        source = await fetchAudioObject(job, part);
      }
      if (!source) {
        throw new AudioConvertError(
          `The audio for "${part.filename}" is no longer available. Delete this recording and upload it again.`,
        );
      }
      let durationMs: number | null = null;
      try {
        durationMs = (await readWavInfo(source)).durationMs;
      } catch {
        // Not a canonical WAV — the provider's own headers still carry a
        // duration, and the merged timeline needs each part's length up front.
        durationMs = await probeDurationMs(source);
      }
      resolved.push({ part, source, durationMs });
    }

    patch(id, { status: 'transcribing' });

    const resolvedStart = new Map<string, number>();
    let cursorMs = 0;
    for (const { part, durationMs } of resolved) {
      if (!part.autoOffset) {
        if (part.startOffsetMs < cursorMs) {
          throw new AudioConvertError(
            overlapMessage(part.startOffsetMs, cursorMs, part.filename),
            'overlap',
          );
        }
        cursorMs = part.startOffsetMs;
      }
      resolvedStart.set(part.id, cursorMs);
      if (durationMs !== null) cursorMs += durationMs;
    }

    // The batch route gates on a single credit (it seeds the trial); this is
    // the real affordability check, against the measured meeting length, before
    // any Speechmatics minutes are spent. A run the account can't afford fails
    // here instead of billing after the fact.
    if (job.ownerId) {
      const needed = Math.max(1, Math.ceil(cursorMs / 60_000));
      if (!(await hasCredits(job.ownerId, needed))) {
        throw new TranscriptionFailedError(
          `This needs ${needed} credits. Add credits to continue.`,
          'out_of_credits',
        );
      }
    }

    const segments: TranscriptSegment[] = [];
    let result: Awaited<ReturnType<typeof transcriptionService.transcribe>>;
    if (resolved.length === 1) {
      // A lone part is transcribed as-is; merging exists only to make speaker
      // labels consistent across more than one recording.
      const only = resolved[0];
      result = await transcriptionService.transcribe({
        filePath: only.source,
        filename: only.part.filename,
        mimeType: only.part.mimeType,
      });
      const startOffsetMs = resolvedStart.get(only.part.id) ?? 0;
      if (only.durationMs == null) only.durationMs = result.durationMs;
      for (const segment of result.segments) {
        segments.push({
          ...segment,
          startMs: startOffsetMs + segment.startMs,
          endMs: startOffsetMs + segment.endMs,
        });
      }
    } else {
      const unmeasured = resolved.find((r) => r.durationMs == null);
      if (unmeasured) {
        throw new AudioConvertError(
          `The length of "${unmeasured.part.filename}" could not be read, so its place on the meeting timeline is unknown. Delete this recording and upload it again.`,
        );
      }
      const mergedPath = join(config.storage.dir, 'audio', job.id, 'merged.wav');
      await mkdir(dirname(mergedPath), { recursive: true });
      cleaned.push(mergedPath);
      await mergeParts(
        resolved.map((r) => ({ filePath: r.source })),
        mergedPath,
      );
      result = await transcriptionService.transcribe({
        filePath: mergedPath,
        filename: 'merged.wav',
        mimeType: 'audio/wav',
      });
      // The merged recording is parts back-to-back, so a segment's timestamp
      // maps to the meeting timeline by whichever part contains it, shifted by
      // that part's resolved start (gaps stay gaps). A boundary timestamp is
      // the last sample of the part before it, so segment ends use <= while
      // starts use <.
      const mergedStarts: number[] = [];
      let mergedCursor = 0;
      for (const { durationMs } of resolved) {
        mergedStarts.push(mergedCursor);
        mergedCursor += durationMs as number;
      }
      const mapMergedTime = (t: number, inclusiveEnd: boolean): number => {
        for (let i = 0; i < resolved.length; i++) {
          const end = mergedStarts[i] + (resolved[i].durationMs ?? 0);
          const within = inclusiveEnd ? t <= end : t < end;
          if (within) return (resolvedStart.get(resolved[i].part.id) ?? 0) + t - mergedStarts[i];
        }
        const last = resolved.length - 1;
        return (resolvedStart.get(resolved[last].part.id) ?? 0) + t - mergedStarts[last];
      };
      for (const segment of result.segments) {
        segments.push({
          ...segment,
          startMs: mapMergedTime(segment.startMs, false),
          endMs: mapMergedTime(segment.endMs, true),
        });
      }
    }

    // The provider output is the pristine transcript, kept for later use once
    // a correction overwrites `transcript`.
    const partDurations = new Map(resolved.map((r) => [r.part.id, r.durationMs]));
    const audios = job.audios.map((part) => ({
      ...part,
      durationMs: partDurations.get(part.id) ?? part.durationMs ?? null,
      startOffsetMs: resolvedStart.get(part.id) ?? part.startOffsetMs,
      autoOffset: undefined,
    }));
    const transcript = {
      id: job.id,
      language: result?.language ?? null,
      durationMs: meetingDurationMs(audios) ?? cursorMs,
      segments,
      source: result?.source ?? 'speechmatics',
      createdAt: new Date().toISOString(),
    };
    patch(id, {
      status: 'completed',
      transcript,
      originalTranscript: transcript,
      audios,
    });

    // Charge the completed run by its measured length. Each run (including a
    // retry) gets its own reference, so a re-transcription is charged again.
    if (job.ownerId) {
      const billedMinutes = Math.max(1, Math.ceil((transcript.durationMs ?? 0) / 60_000));
      await debitUsage(
        job.ownerId,
        `transcribe:${job.id}:${randomUUID()}`,
        billedMinutes,
        'transcribe',
      );
    }
  } catch (err) {
    const error = err as Error;
    // A missing part or an overlapping timeline can never be fixed by retrying
    // (the recording is gone, or the schedule is invalid), so mark it
    // non-retryable. Provider-side failures stay retryable.
    const invalidAudio = error instanceof AudioConvertError;
    const overlap = invalidAudio && error.code === 'overlap';
    patch(id, {
      status: 'failed',
      error: {
        code: overlap
          ? 'overlapping_parts'
          : invalidAudio
            ? 'invalid_audio'
            : error instanceof TranscriptionUnavailableError ||
                error instanceof TranscriptionFailedError
              ? error.code
              : 'transcription_failed',
        message: overlap
          ? `The recordings overlap on the timeline. ${error.message}`
          : error.message,
        retryable:
          error instanceof TranscriptionUnavailableError ||
          error instanceof TranscriptionFailedError
            ? error.retryable
            : !invalidAudio,
      },
    });
  } finally {
    runningJobs.delete(id);
    for (const path of cleaned) await unlink(path).catch(() => {});
  }
}

/** Fetches a part from the bucket when no local copy survived a cold start. */
async function fetchAudioObject(job: StoredJob, part: StoredPart): Promise<string> {
  const dir = join(config.storage.dir, 'audio', job.id);
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${part.id}${extname(part.storagePath ?? part.filename) || '.wav'}`);
  // Streamed straight to disk so a large recording is never buffered whole.
  await downloadAudioObjectToFile(job.ownerId, part.storagePath ?? '', path);
  // The restored copy becomes the retained local source for this process.
  part.filePath = path;
  return path;
}

export function canRetry(job: Job): boolean {
  return job.status === 'failed' && Boolean(job.error?.retryable);
}

export async function retryJob(id: string): Promise<boolean> {
  const job = getJob(id);
  if (!job || !canRetry(job)) return false;
  void runJob(id);
  return true;
}

/** Owner id never leaves the server: the same shape is served to owners and
 * over share links, so it must not leak the account that owns the workspace. */
export type PublicJob = Omit<
  Job,
  'audios' | 'sharePasswordHash' | 'ownerId' | 'originalTranscript'
> & {
  audios: MeetingPart[];
  shareEnabled: boolean;
  shareRequiresPassword: boolean;
};

export type PublicJobOptions = {
  /** Null out the editor email on transcript edit history (share consumers). */
  hideEditorEmails?: boolean;
};

export function toPublicJob(job: StoredJob, options: PublicJobOptions = {}): PublicJob {
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    speakerNames: job.speakerNames,
    transcript: job.transcript,
    transcriptEdits: options.hideEditorEmails
      ? job.transcriptEdits.map((edit) => ({ ...edit, by: null }))
      : job.transcriptEdits,
    notes: options.hideEditorEmails ? job.notes.map((note) => ({ ...note, by: null })) : job.notes,
    structuredMinutes: job.structuredMinutes,
    structuredMinutesStale: job.structuredMinutesStale,
    shareToken: job.shareToken,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    audios: job.audios.map((part) => toPublicPart(part)),
    shareEnabled: job.shareEnabled ?? job.shareToken !== null,
    shareRequiresPassword: job.shareRequiresPassword ?? job.sharePasswordHash !== null,
    // The edit list is owner-facing: share consumers never see who can edit.
    ...(options.hideEditorEmails ? {} : { editors: job.editors ?? [] }),
  };
}
