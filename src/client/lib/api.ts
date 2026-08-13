import type { Job, JobSummary, Transcript } from '~/shared/types';
import type { MeetingMinutes } from '~/shared/types';
import {
  getAccessToken,
  getAuthState,
  getSupabaseHttp,
  handleUnauthorizedRequest,
} from '~/client/auth/session';

const TOKEN_KEY = 'openminutes-token';

export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage unavailable — the next request will fail with auth_required.
  }
}

function authHeaders(): Record<string, string> {
  const sessionToken = getAccessToken();
  if (sessionToken) return { Authorization: `Bearer ${sessionToken}` };
  // Legacy shared-secret mode (no Supabase configured).
  const legacy = getToken();
  return legacy ? { 'x-openminutes-token': legacy } : {};
}

async function readError(res: Response): Promise<never> {
  let body: { error?: { code?: string; message?: string } } | null = null;
  try {
    body = await res.json();
  } catch {
    // fall through to a generic message
  }
  if (
    res.status === 401 &&
    (body?.error?.code === 'auth_required' || body?.error?.code === 'auth_invalid')
  ) {
    await handleUnauthorizedRequest();
  }
  throw new ApiError(
    body?.error?.code ?? 'request_failed',
    body?.error?.message ?? `The server responded with ${res.status}.`,
  );
}

export type UploadProgress = {
  loaded: number;
  /** Bytes to upload; null when the browser can't report a total. */
  total: number | null;
};

/**
 * Uploads a recording to start transcription.
 *
 * Signed-in Supabase mode: the audio goes straight to the private
 * `audio-uploads` storage bucket (Vercel Functions reject request bodies over
 * 4.5 MB, so it must not pass through the API), then the server is told where
 * to fetch it from. Legacy/guest mode: the raw body streams to the API as
 * before — the option selected per deployment.
 */
export async function createTranscription(
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<{ jobId: string }> {
  const storagePath = await tryUploadToStorage(file, onProgress);
  const res = storagePath
    ? await createFromStorage(file, storagePath)
    : await uploadFile(file, onProgress);
  if (!res.ok) await readError(res);
  const data = (await res.json()) as { jobId?: string };
  if (!data.jobId) throw new ApiError('missing_job', 'No job was returned.');
  return { jobId: data.jobId };
}

/** Bucket object path for an account's upload, or null when not applicable. */
async function tryUploadToStorage(
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<string | null> {
  const auth = getAuthState();
  if (auth.status !== 'signed-in') return null;
  const http = getSupabaseHttp();
  if (!http) return null;
  const path = `${auth.user.id}/${globalThis.crypto.randomUUID()}${fileExtension(file.name)}`;
  await uploadToStorage(http, auth.token, path, file, onProgress);
  return path;
}

/** Tells the server a recording is waiting in storage for it to pull. */
function createFromStorage(file: File, path: string): Promise<Response> {
  return fetch('/api/transcribe', {
    method: 'POST',
    headers: {
      'x-openminutes-filename': file.name,
      'x-openminutes-storage-path': path,
      'x-openminutes-size': String(file.size),
      Authorization: `Bearer ${getAccessToken()}`,
    },
  });
}

/**
 * Uploads the file to Supabase Storage in a single pass. XHR gives us upload
 * progress (fetch does not), mirroring the legacy raw-body upload below.
 */
function uploadToStorage(
  http: { url: string; publishableKey: string },
  token: string,
  path: string,
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${http.url}/storage/v1/object/audio-uploads/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', http.publishableKey);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable) {
        onProgress({ loaded: e.loaded, total: e.total });
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(
          new ApiError('storage_upload_failed', `The audio could not be uploaded (${xhr.status}).`),
        );
      }
    };
    xhr.onerror = () => reject(new ApiError('network', 'Could not reach the server.'));
    xhr.onabort = () => reject(new ApiError('aborted', 'The upload was cancelled.'));
    xhr.send(file);
  });
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

/**
 * fetch() gives no upload progress, so use XHR for the one request where
 * progress matters (the initial upload). The file is sent raw; the filename
 * travels in a header.
 */
function uploadFile(
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/transcribe');
    xhr.setRequestHeader('x-openminutes-filename', file.name);
    const sessionToken = getAccessToken();
    if (sessionToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
    } else {
      const token = getToken();
      if (token) xhr.setRequestHeader('x-openminutes-token', token);
    }
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable) {
        onProgress({ loaded: e.loaded, total: e.total });
      }
    };
    xhr.onload = () => {
      resolve(
        new Response(JSON.stringify(xhr.response ?? null), {
          status: xhr.status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    };
    xhr.onerror = () => reject(new ApiError('network', 'Could not reach the server.'));
    xhr.onabort = () => reject(new ApiError('aborted', 'The upload was cancelled.'));
    xhr.send(file);
  });
}

export async function getJob(jobId: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    headers: authHeaders(),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function listJobs(): Promise<JobSummary[]> {
  const res = await fetch('/api/jobs', {
    headers: authHeaders(),
  });
  if (!res.ok) await readError(res);
  const data = (await res.json()) as { jobs?: JobSummary[] };
  return data.jobs ?? [];
}

export async function retryTranscription(jobId: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers: authHeaders(),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function deleteJob(jobId: string): Promise<void> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) await readError(res);
}

export async function saveTranscript(jobId: string, transcript: Transcript): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ transcript }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function renameJob(jobId: string, title: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function saveSpeakerNames(
  jobId: string,
  speakerNames: Record<string, string>,
): Promise<Job> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ speakerNames }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export type GeneratedMinutes = {
  template: string;
  content: string;
  model: string;
};

/** Asks the server to generate minutes for a job with the given template. */
export async function generateAiMinutes(
  jobId: string,
  template: string,
): Promise<GeneratedMinutes> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ template }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as GeneratedMinutes;
}

/** Fetches persisted structured minutes, generating them on first request.
 * Pass regenerate: true to force a fresh LLM pass. */
export async function fetchStructuredMinutes(
  jobId: string,
  options: { regenerate?: boolean } = {},
): Promise<MeetingMinutes> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/structured-minutes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ regenerate: options.regenerate ?? false }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as MeetingMinutes;
}

/* ── Shared workspace (link-based read / password-gated editing) ─────── */

const SHARE_PASSWORD_KEY = 'openminutes-share-password';

/** The share password for a link, kept for the session only. */
export function getSharePassword(shareToken: string): string | null {
  try {
    return sessionStorage.getItem(`${SHARE_PASSWORD_KEY}:${shareToken}`);
  } catch {
    return null;
  }
}

export function setSharePassword(shareToken: string, password: string): void {
  try {
    sessionStorage.setItem(`${SHARE_PASSWORD_KEY}:${shareToken}`, password);
  } catch {
    // Storage unavailable — editing just won't unlock until a refresh.
  }
}

function shareHeaders(shareToken: string): Record<string, string> {
  const password = getSharePassword(shareToken);
  return {
    // Editing shared workspaces requires the (signed-in) account as well as the
    // link password, so every read/write carries both when available.
    ...authHeaders(),
    ...(password ? { 'x-share-password': password } : {}),
  };
}

export type SharedJobResponse = {
  /** Null when the link is password-protected and the password hasn't been
   * unlocked for this session. */
  job: Job | null;
  requiresPassword: boolean;
};

/** Public read of a workspace via its share link. */
export async function getSharedJob(shareToken: string): Promise<SharedJobResponse> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
    headers: shareHeaders(shareToken),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as SharedJobResponse;
}

/** Confirms a share password and remembers it for the session. */
export async function verifySharePassword(shareToken: string, password: string): Promise<void> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) await readError(res);
  setSharePassword(shareToken, password);
}

export async function saveTranscriptShared(
  shareToken: string,
  transcript: Transcript,
): Promise<Job> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...shareHeaders(shareToken) },
    body: JSON.stringify({ transcript }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function renameJobShared(shareToken: string, title: string): Promise<Job> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...shareHeaders(shareToken) },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function saveSpeakerNamesShared(
  shareToken: string,
  speakerNames: Record<string, string>,
): Promise<Job> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...shareHeaders(shareToken) },
    body: JSON.stringify({ speakerNames }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as Job;
}

export async function generateAiMinutesShared(
  shareToken: string,
  template: string,
): Promise<GeneratedMinutes> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...shareHeaders(shareToken) },
    body: JSON.stringify({ template }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as GeneratedMinutes;
}

export async function fetchStructuredMinutesShared(
  shareToken: string,
  options: { regenerate?: boolean } = {},
): Promise<MeetingMinutes> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}/structured-minutes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...shareHeaders(shareToken) },
    body: JSON.stringify({ regenerate: options.regenerate ?? false }),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as MeetingMinutes;
}

export type ShareConfigResult = {
  shareToken: string | null;
  shareEnabled: boolean;
  shareRequiresPassword: boolean;
};

/** Owner-only: enable/disable sharing and set the share password. */
export async function setShareConfig(
  jobId: string,
  opts: { enabled: boolean; password: string | null },
): Promise<ShareConfigResult> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/share`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(opts),
  });
  if (!res.ok) await readError(res);
  return (await res.json()) as ShareConfigResult;
}
