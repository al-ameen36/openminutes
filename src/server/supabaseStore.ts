import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { ReadableStream } from 'node:stream/web';

import type { StoredJob } from './jobs';
import { normaliseParts } from './audioParts';
import { config } from './config';
import { transientFetch } from './transientFetch';
import { capMap } from './capMap';

/**
 * Server-side data access to the `jobs` Supabase table. Only ever used from
 * server code: the browser talks to our /api routes, and those routes drive
 * these functions with either the account's verified access token (owner,
 * scoped by RLS) or, for share links, with the token/password that the
 * SECURITY DEFINER functions verify themselves.
 *
 * Jobs are persisted atomically via `save_job_snapshot` (whole JSON snapshot).
 * Reads reconstruct the StoredJob shape from normalized columns + child tables
 * via `load_owned_job(s)` and `get_shared_job`.
 */

// Current access token per owner, recorded whenever the account authenticates.
// Owner writes (including the background transcription run) use this to carry
// the right RLS identity.
const MAX_TOKENS = 256;
const ownerTokens = new Map<string, string>();

export function rememberOwnerToken(ownerId: string, token: string): void {
  ownerTokens.set(ownerId, token);
  capMap(ownerTokens, MAX_TOKENS);
}

function ownerToken(ownerId: string): string | null {
  return ownerTokens.get(ownerId) ?? null;
}

/** The account's recorded access token, or null when unknown/stale. */
export function ownerAccessToken(ownerId: string | null): string | null {
  return ownerId ? (ownerTokens.get(ownerId) ?? null) : null;
}

/**
 * Creates a client authenticated as a real signed-in user (JWT). The
 * publishableKey goes on apikey; the JWT goes on Authorization — this is the
 * correct pattern for user JWTs, which PostgREST verifies independently.
 * Do NOT call this with the secret key: use systemClient() instead.
 */
function client(token: string | null): SupabaseClient {
  return createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: transientFetch,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    },
  });
}

/** The secret-key (admin) client, or null when no secret key is configured.
 * Background writes that must outlive a signed-in session (the transcription
 * pipeline's debounced upsert) go through this so an expired owner access
 * token can never strand a job. */
function systemClient(): SupabaseClient | null {
  if (!config.supabase.secretKey) return null;
  return createClient(config.supabase.url, config.supabase.secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: transientFetch },
  });
}

/** RPC client for the SECURITY DEFINER functions (share + job sweeps), which
 * migration 0014 revoked from the published anon key: always the secret key.
 *
 * Uses systemClient(), so the secret key goes on the apikey header (and is
 * mirrored to Authorization by supabase-js). */
function rpcClient(): SupabaseClient {
  const sys = systemClient();
  if (!sys) throw new Error('rpcClient: SUPABASE_SECRET_KEY is required');
  return sys;
}

/** Cheap reachability probe for the health endpoint. Returns an error message,
 * or null when the durable store answers. Skipped when no secret-key client
 * is configured (dev/guest mode — nothing to probe). Bounded by a timeout so a
 * degraded host never hangs the health check. */
export async function checkStorageReachable(): Promise<string | null> {
  if (!config.supabase.secretKey) return null;
  try {
    const res = await transientFetch(`${config.supabase.url}/rest/v1/jobs?select=id&limit=1`, {
      headers: {
        apikey: config.supabase.secretKey,
        Authorization: `Bearer ${config.supabase.secretKey}`,
        Accept: 'application/json',
        'Accept-Profile': 'public',
      },
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok ? null : `storage probe failed: ${res.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : 'storage probe failed';
  }
}

/** Bearer headers for storage-bucket calls: the secret key when configured
 * (long-lived), otherwise the account's access token.
 *
 * The secret key is sent on `apikey` (the gateway's primary auth surface) and
 * mirrored to `Authorization: Bearer` — both are tolerated. The account token
 * path uses the publishable key for `apikey` and the user JWT for Bearer. */
function bearerHeaders(ownerId: string | null): Record<string, string> {
  const serviceKey = config.supabase.secretKey;
  if (serviceKey) {
    return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  }
  const headers: Record<string, string> = { apikey: config.supabase.publishableKey };
  const token = ownerAccessToken(ownerId);
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** Serializes a StoredJob to the JSON snapshot accepted by save_job_snapshot. */
export function jobToSnapshot(job: StoredJob): Record<string, unknown> {
  const {
    id,
    ownerId,
    shareToken,
    sharePasswordHash,
    audios,
    shareEnabled,
    shareRequiresPassword,
    ...data
  } = job;
  void shareEnabled;
  void shareRequiresPassword;
  const cleanAudios = audios.map((part) => {
    const { filePath, ...meta } = part;
    void filePath;
    return meta;
  });
  return {
    ...data,
    id,
    ownerId,
    shareToken,
    sharePasswordHash,
    audios: cleanAudios,
  };
}

/** Rebuilds a StoredJob from the reassembled snapshot returned by load_owned_job(s)
 * or get_shared_job. Local staging file paths are never persisted, so they
 * come back empty; storage paths are retained for re-fetching. */
export function jobFromSnapshot(snapshot: Record<string, unknown>): StoredJob {
  const { ownerId, shareToken, sharePasswordHash, audio, ...rest } = snapshot;
  void ownerId;
  void shareToken;
  void sharePasswordHash;
  void audio;
  return {
    ...(rest as Omit<StoredJob, 'ownerId' | 'shareToken' | 'sharePasswordHash' | 'audios'>),
    ownerId: snapshot.ownerId as string | null,
    shareToken: snapshot.shareToken as string | null,
    sharePasswordHash: snapshot.sharePasswordHash as string | null,
    audios: normaliseParts({ audios: snapshot.audios, audio: snapshot.audio }),
  } as StoredJob;
}

/** Inserts or replaces the row for an owner-owned job. Uses the service role
 * key when configured (no token expiry), otherwise the owner's access token.
 * Returns false when the write didn't reach the database. */
export async function upsertOwnedJob(job: StoredJob): Promise<boolean> {
  const sys = systemClient();
  if (sys) {
    const { error } = await sys.rpc('save_job_snapshot', { p_job: jobToSnapshot(job) });
    if (error) {
      console.error(`[supabase] upsert job ${job.id} failed:`, error.message);
      return false;
    }
    return true;
  }
  const token = job.ownerId ? ownerToken(job.ownerId) : null;
  if (!token) return false;
  const { error } = await client(token).rpc('save_job_snapshot', { p_job: jobToSnapshot(job) });
  if (error) {
    console.error(`[supabase] upsert job ${job.id} failed:`, error.message);
    return false;
  }
  return true;
}

/** Deletes expired rows for an owner and returns the surviving jobs. */
export async function listOwnedJobs(ownerId: string): Promise<StoredJob[]> {
  const sys = systemClient();
  if (!sys) return [];
  const ttlCutoff = new Date(Date.now() - config.jobs.ttlMs).toISOString();
  const { data, error } = await sys.rpc('load_owned_jobs', {
    p_owner: ownerId,
    p_cutoff: ttlCutoff,
  });
  if (error) {
    console.error('[supabase] list jobs failed:', error.message);
    return [];
  }
  return (data as unknown as Record<string, unknown>[]).map(jobFromSnapshot);
}

/** Reads a single owner-owned job, or null when it doesn't exist (RLS-scoped)
 * or is past its retention cutoff. */
export async function getOwnedJob(ownerId: string, id: string): Promise<StoredJob | null> {
  const sys = systemClient();
  if (!sys) return null;
  const ttlCutoff = new Date(Date.now() - config.jobs.ttlMs).toISOString();
  const { data, error } = await sys.rpc('load_owned_job', {
    p_owner: ownerId,
    p_id: id,
    p_cutoff: ttlCutoff,
  });
  if (error) {
    console.error(`[supabase] get job ${id} failed:`, error.message);
    return null;
  }
  return data ? jobFromSnapshot(data as Record<string, unknown>) : null;
}

/** Deletes an owner-owned job (RLS-scoped via the RPC's owner check). */
export async function deleteOwnedJob(ownerId: string, id: string): Promise<boolean> {
  const sys = systemClient();
  if (!sys) return false;
  // There's no dedicated RPC for this yet; fall back to direct delete with service key.
  // The service key bypasses RLS, so we must check ownership ourselves.
  const job = await getOwnedJob(ownerId, id);
  if (!job) return false;
  const { error } = await sys.from('jobs').delete().eq('id', id);
  return !error;
}

/**
 * Streams a retained audio object from the owner-scoped bucket straight to
 * disk, so a large recording is never buffered whole in memory.
 */
export async function downloadAudioObjectToFile(
  ownerId: string | null,
  path: string,
  destPath: string,
): Promise<void> {
  const res = await transientFetch(
    `${config.supabase.url}/storage/v1/object/audio-uploads/${path}`,
    { headers: bearerHeaders(ownerId) },
  );
  if (!res.ok) throw new Error(`audio download failed: ${res.status}`);
  await mkdir(dirname(destPath), { recursive: true });
  await pipeline(
    Readable.fromWeb(res.body as unknown as ReadableStream<Uint8Array>),
    createWriteStream(destPath),
  );
}

/** Best-effort removal of a retained audio object from the bucket. */
export async function deleteAudioObject(ownerId: string | null, path: string): Promise<void> {
  await fetch(`${config.supabase.url}/storage/v1/object/audio-uploads/${path}`, {
    method: 'DELETE',
    headers: bearerHeaders(ownerId),
  }).catch(() => {});
}

/** Retention cutoff for share lookups and row prunes — JOB_TTL_MS is the
 * single source of truth, and the SQL shares it via p_cutoff. */
function retentionCutoff(): string {
  return new Date(Date.now() - config.jobs.ttlMs).toISOString();
}

/** Fails rows still mid-flight after a restart, so the client's poll stops and
 * the owner can retry. See migration 0007. */
export async function failStaleJobs(cutoff: Date): Promise<number> {
  const { data, error } = await rpcClient().rpc('jobs_fail_stale', {
    p_cutoff: cutoff.toISOString(),
  });
  if (error) {
    console.error('[supabase] fail stale jobs:', error.message);
    return 0;
  }
  return Number(data) || 0;
}

/** Deletes rows past the retention cutoff — the map-side TTL prune mirrored
 * onto the table so expired workspaces stop resolving and the table stays
 * bounded. Returns the number of rows removed. */
export async function pruneExpiredJobs(cutoff: Date): Promise<number> {
  const { data, error } = await rpcClient().rpc('jobs_prune_expired', {
    p_cutoff: cutoff.toISOString(),
  });
  if (error) {
    console.error('[supabase] prune expired jobs:', error.message);
    return 0;
  }
  return Number(data) || 0;
}

/** Public job for a share token, or null when no job shares it (or the row is
 * past its retention cutoff). */
export async function getSharedJob(token: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await rpcClient().rpc('get_shared_job', {
    p_token: token,
    p_cutoff: retentionCutoff(),
  });
  if (error) {
    console.error('[supabase] get_shared_job:', error.message);
    return null;
  }
  return data as Record<string, unknown> | null;
}

/** Share-password check against the row's bcrypt hash, in SQL. Returns false
 * for rows past the retention cutoff. */
export async function verifySharePassword(token: string, password: string): Promise<boolean> {
  const { data, error } = await rpcClient().rpc('verify_share_password', {
    p_token: token,
    p_password: password,
    p_cutoff: retentionCutoff(),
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
  const { data, error } = await rpcClient().rpc('write_shared_job', {
    p_token: token,
    p_password: password,
    p_changes: changes,
    p_cutoff: retentionCutoff(),
  });
  if (error) {
    console.error('[supabase] write_shared_job:', error.message);
    return null;
  }
  return data as Record<string, unknown> | null;
}

/** The public share shape from a shared-job RPC result. Local paths and
 * owner-scoped storage paths never leave the server. */
export function sharedJobFromRpc(value: Record<string, unknown>): StoredJob | null {
  const parts = normaliseParts({ audios: value.audios, audio: value.audio }).map((part) => ({
    ...part,
    storagePath: undefined,
  }));
  return {
    ...(value as object),
    ownerId: null,
    shareToken: null,
    sharePasswordHash: null,
    audios: parts,
    audio: undefined,
    editors: undefined,
  } as unknown as StoredJob;
}

/** Replaces a job's whole editor list after verifying ownership in SQL.
 * Returns false when the write didn't reach the database. */
export async function saveShareEditors(
  jobId: string,
  ownerId: string,
  emails: string[],
): Promise<boolean> {
  const { error } = await rpcClient().rpc('save_share_editors', {
    p_job: jobId,
    p_owner: ownerId,
    p_emails: emails,
  });
  if (error) {
    console.error('[supabase] save_share_editors:', error.message);
    return false;
  }
  return true;
}

/** Whether an account email may edit this shared workspace (transcript only). */
export async function isShareEditor(jobId: string, email: string | null): Promise<boolean> {
  if (!email) return false;
  const { data, error } = await rpcClient().rpc('is_share_editor', {
    p_job: jobId,
    p_email: email,
  });
  return !error && data === true;
}
