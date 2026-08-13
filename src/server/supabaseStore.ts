import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { StoredJob } from './jobs';
import { config } from './config';

/**
 * Server-side data access to the `jobs` Supabase table. Only ever used from
 * server code: the browser talks to our /api routes, and those routes drive
 * these functions with either the account's verified access token (owner,
 * scoped by RLS) or, for share links, with the token/password that the
 * SECURITY DEFINER functions verify themselves.
 *
 * A job's `data` jsonb column is the whole StoredJob minus `ownerId`,
 * `shareToken`, `sharePasswordHash`, the local audio `filePath` and the two
 * derived share flags — the pieces that must never be public.
 */

type JobRow = {
  id: string;
  owner_id: string | null;
  share_token: string | null;
  share_password_hash: string | null;
  data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

// Current access token per owner, recorded whenever the account authenticates.
// Owner writes (including the background transcription run) use this to carry
// the right RLS identity.
const MAX_TOKENS = 256;
const ownerTokens = new Map<string, string>();

export function rememberOwnerToken(ownerId: string, token: string): void {
  ownerTokens.set(ownerId, token);
  if (ownerTokens.size > MAX_TOKENS) {
    const oldest = ownerTokens.keys().next().value;
    if (oldest !== undefined) ownerTokens.delete(oldest);
  }
}

function ownerToken(ownerId: string): string | null {
  return ownerTokens.get(ownerId) ?? null;
}

function client(token: string | null): SupabaseClient {
  return createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  });
}

/** Serializes a job to its `jobs` row. Owner id and share fields become real
 * columns (RLS keys); the local audio path and derived share flags never
 * leave the server. Exported for testing. */
export function jobToRow(job: StoredJob): JobRow {
  const {
    id,
    ownerId,
    shareToken,
    sharePasswordHash,
    audio,
    shareEnabled,
    shareRequiresPassword,
    ...data
  } = job;
  void shareEnabled;
  void shareRequiresPassword;
  const { filePath, ...audioData } = audio;
  void filePath;
  return {
    id,
    owner_id: ownerId,
    share_token: shareToken,
    share_password_hash: sharePasswordHash,
    data: { ...data, id, audio: audioData },
    created_at: job.createdAt,
    updated_at: job.updatedAt,
  };
}

/** Rebuilds a job from a row. The staging file path is never persisted, so it
 * comes back empty. Exported for testing. */
export function rowToJob(row: JobRow): StoredJob {
  const { audio, ...rest } = row.data as unknown as Omit<
    StoredJob,
    'ownerId' | 'shareToken' | 'sharePasswordHash' | 'audio'
  > & { audio: Omit<StoredJob['audio'], 'filePath'> };
  return {
    ...rest,
    ownerId: row.owner_id,
    shareToken: row.share_token,
    sharePasswordHash: row.share_password_hash,
    audio: { ...audio, filePath: '' },
  } as StoredJob;
}

/** Inserts or replaces the row for an owner-owned job, scoped by RLS.
 * Returns false when the write didn't reach the database. */
export async function upsertOwnedJob(job: StoredJob): Promise<boolean> {
  const token = job.ownerId ? ownerToken(job.ownerId) : null;
  if (!token) return false;
  const { error } = await client(token).from('jobs').upsert(jobToRow(job), { onConflict: 'id' });
  if (error) {
    console.error(`[supabase] upsert job ${job.id} failed:`, error.message);
    return false;
  }
  return true;
}

/** Deletes expired rows for an owner and returns the surviving jobs. */
export async function listOwnedJobs(ownerId: string): Promise<StoredJob[]> {
  const token = ownerToken(ownerId);
  if (!token) return [];
  const db = client(token);
  const ttlCutoff = new Date(Date.now() - config.jobs.ttlMs).toISOString();
  await db.from('jobs').delete().eq('owner_id', ownerId).lt('updated_at', ttlCutoff);
  const { data, error } = await db
    .from('jobs')
    .select('id,owner_id,share_token,share_password_hash,data,created_at,updated_at')
    .eq('owner_id', ownerId);
  if (error) {
    console.error('[supabase] list jobs failed:', error.message);
    return [];
  }
  return (data as unknown as JobRow[]).map(rowToJob);
}

/** Reads a single owner-owned job, or null when it doesn't exist (RLS-scoped). */
export async function getOwnedJob(ownerId: string, id: string): Promise<StoredJob | null> {
  const token = ownerToken(ownerId);
  if (!token) return null;
  const { data, error } = await client(token)
    .from('jobs')
    .select('id,owner_id,share_token,share_password_hash,data,created_at,updated_at')
    .eq('id', id)
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) {
    console.error(`[supabase] get job ${id} failed:`, error.message);
    return null;
  }
  return data ? rowToJob(data as unknown as JobRow) : null;
}

/** Deletes an owner-owned job (RLS-scoped). */
export async function deleteOwnedJob(ownerId: string, id: string): Promise<boolean> {
  const token = ownerToken(ownerId);
  if (!token) return false;
  const { error } = await client(token).from('jobs').delete().eq('id', id).eq('owner_id', ownerId);
  return !error;
}

/** Public job for a share token, or null when no job shares it. */
export async function getSharedJob(token: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await client(null).rpc('get_shared_job', {
    p_token: token,
  });
  if (error) {
    console.error('[supabase] get_shared_job:', error.message);
    return null;
  }
  return (data as Record<string, unknown> | null) ?? null;
}

/** Share-password check against the row's bcrypt hash, in SQL. */
export async function verifySharePassword(token: string, password: string): Promise<boolean> {
  const { data, error } = await client(null).rpc('verify_share_password', {
    p_token: token,
    p_password: password,
  });
  return !error && data === true;
}

/**
 * Applies a whitelisted change set to a shared job (title, speakerNames,
 * transcript, structuredMinutes, structuredMinutesStale). Returns the updated
 * public job, or null when the token is unknown or the password is wrong.
 */
export async function writeSharedJob(
  token: string,
  password: string | null,
  changes: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await client(null).rpc('write_shared_job', {
    p_token: token,
    p_password: password,
    p_changes: changes,
  });
  if (error) {
    console.error('[supabase] write_shared_job:', error.message);
    return null;
  }
  return (data as Record<string, unknown> | null) ?? null;
}

/** The public share shape from a shared-job RPC result. */
export function sharedJobFromRpc(value: Record<string, unknown>): StoredJob | null {
  const audio = value.audio as (Omit<StoredJob['audio'], 'filePath'> & object) | undefined;
  if (!audio) return null;
  return {
    ...(value as object),
    ownerId: null,
    shareToken: null,
    sharePasswordHash: null,
    audio: { ...audio, filePath: '' },
  } as unknown as StoredJob;
}
