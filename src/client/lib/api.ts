import type { Job, JobSummary, Transcript, TranscriptChange, TranscriptNote } from '~/shared/types';
import type { MeetingMinutes } from '~/shared/types';
import type { BillingSnapshot } from '~/shared/billing';
import { fileExtension } from '~/client/lib/format';
import { track } from '~/client/analytics';
import {
  ensureFreshAccessToken,
  getAccessToken,
  getAuthState,
  getSupabaseHttp,
  handleUnauthorizedRequest,
  refreshAccessToken,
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

function authHeaders(): Record<string, string> {
  const sessionToken = getAccessToken();
  if (sessionToken) return { Authorization: `Bearer ${sessionToken}` };
  // Legacy shared-secret mode (no Supabase configured).
  const legacy = getToken();
  return legacy ? { 'x-openminutes-token': legacy } : {};
}

/**
 * Rebuilds a request's auth headers from the current session state, so a
 * request never leaves with a token that was already stale when it was built
 * (e.g. the caller read the token a moment before a refresh).
 */
function withAuthHeaders(init: RequestInit): Headers {
  const headers = new Headers(init.headers);
  if (headers.has('Authorization')) {
    const token = getAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  } else if (headers.has('x-openminutes-token')) {
    const token = getToken();
    if (token) headers.set('x-openminutes-token', token);
  }
  return headers;
}

type ErrorBody = { error?: { code?: string; message?: string } } | null;

async function readErrorBody(res: Response): Promise<ErrorBody> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** A 401 whose code the server reserves for a rejected session. A 503
 * `auth_unavailable` (the server couldn't reach its auth provider) is NOT
 * this: that must never log anyone out, only retry. */
function isAuthRejection(status: number, body: ErrorBody): boolean {
  return (
    status === 401 &&
    (body?.error?.code === 'auth_required' || body?.error?.code === 'auth_invalid')
  );
}

/** A friendly fallback when the server responds without a structured error
 * body, so users never see a bare status code. */
function serverErrorMessage(status: number): string {
  if (status === 429) return 'Too many requests from this connection. Wait a moment and try again.';
  if (status >= 500) {
    return 'Something went wrong on our end. Please try again in a moment.';
  }
  return 'Something went wrong with that request. Please try again.';
}

/** Maps a failed storage-upload response to a message the user can act on.
 * Supabase returns `{ error, message, code }`; the staging endpoint returns the
 * app's `{ error: { code, message } }` shape. */
function storageUploadMessage(status: number, body: unknown): string {
  const raw = (body ?? {}) as {
    message?: string;
    code?: string;
    error?: { code?: string; message?: string };
  };
  const code = raw.code ?? raw.error?.code;
  const message = raw.message ?? raw.error?.message;
  if (code === 'InvalidMimeType') {
    return "This file type isn't allowed for upload. Try a different audio format.";
  }
  if (code === 'EntityTooLarge' || code === 'PayloadTooLarge') {
    return 'This file is too large to upload.';
  }
  if (code === 'KeyAlreadyExists' || status === 409) {
    return 'A file with this name already exists. Try again.';
  }
  if (status === 403) {
    return "You don't have permission to upload here. Please sign in again.";
  }
  if (message) return message;
  if (status >= 500) return 'Something went wrong on our end. Please try again.';
  return 'The audio could not be uploaded. Please try again.';
}

/**
 * fetch with the auth story built in:
 *
 * - Requests always carry a live token: `ensureFreshAccessToken` refreshes
 *   early when the current one is about to expire, so a backgrounded tab that
 *   missed its timer can't send a dead token.
 * - A 401 (rejected token) is retried once after a forced refresh — an expired
 *   access token is normally recoverable via the refresh token.
 * - Only when the refresh itself is rejected do we treat the session as
 *   genuinely dead: clear it and bounce to sign-in.
 * - A 503 `auth_unavailable` falls through as a plain retryable error.
 */
async function send(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
  await ensureFreshAccessToken();
  const res = await fetch(path, { ...init, headers: withAuthHeaders(init) });
  if (res.ok) return res;

  const body = await readErrorBody(res);
  if (!retried && isAuthRejection(res.status, body)) {
    const token = await refreshAccessToken();
    if (token) return send(path, init, true);
    // Refresh rejected → the session is genuinely gone; clear it and send the
    // user to sign-in. The error still surfaces for the query/mutation.
    await handleUnauthorizedRequest();
  }
  throw new ApiError(
    body?.error?.code ?? 'request_failed',
    body?.error?.message ?? serverErrorMessage(res.status),
  );
}

async function jsonRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await send(path, init)).json() as T;
}

/** Bodyless request; the server may respond with an empty body. */
async function request(path: string, init: RequestInit = {}): Promise<void> {
  await send(path, init);
}

/** Sends a JSON body to a job-style resource (owner or share) and parses the result. */
function jobMutation<T>(
  path: string,
  method: 'PATCH' | 'POST',
  headers: Record<string, string>,
  body: Record<string, unknown>,
): Promise<T> {
  return jsonRequest<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

export type UploadProgress = {
  loaded: number;
  /** Bytes to upload; null when the browser can't report a total. */
  total: number | null;
};

export type MeetingPartUpload = {
  file: File;
};

export type MeetingUploadProgress = UploadProgress & { partIndex: number };

/**
 * Uploads a meeting's audio parts and creates (or extends) a workspace.
 *
 * The client only hands the server the files; the server measures each
 * recording and decides where every part sits on the timeline.
 *
 * Signed-in Supabase mode: each part goes straight to the private
 * `audio-uploads` storage bucket (function hosts reject request bodies over a
 * small cap, so audio must not pass through the API). Legacy/guest mode: each
 * part streams to the staging endpoint as before. One batch request then tells
 * the server what was uploaded.
 */
export async function createMeetingFromParts(
  parts: MeetingPartUpload[],
  opts: {
    /** When set, the parts are appended to this meeting instead of a new one. */
    addToJobId?: string;
    onProgress?: (progress: MeetingUploadProgress) => void;
  } = {},
): Promise<{ jobId: string }> {
  const uploadId = globalThis.crypto.randomUUID();
  track('meeting_upload_started', { parts: parts.length, append: Boolean(opts.addToJobId) });
  const manifest: {
    filename: string;
    size: number;
    storagePath?: string;
    partId?: string;
  }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const { file } = parts[i];
    const progress = (p: UploadProgress) => opts.onProgress?.({ ...p, partIndex: i });
    const storagePath = await tryUploadToStorage(file, progress);
    if (storagePath) {
      manifest.push({
        filename: file.name,
        size: file.size,
        storagePath,
      });
    } else {
      const partId = await stageTranscriptionPart(file, uploadId, progress);
      manifest.push({ filename: file.name, size: file.size, partId });
    }
  }

  const data = await jsonRequest<{ jobId?: string }>('/api/transcribe/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      uploadId,
      ...(opts.addToJobId ? { jobId: opts.addToJobId } : {}),
      parts: manifest,
    }),
  });
  if (!data.jobId) throw new ApiError('missing_job', 'No job was returned.');
  return { jobId: data.jobId };
}

/** Streams one part to the server's staging area, returning its id. */
function stageTranscriptionPart(
  file: File,
  uploadId: string,
  onProgress?: (progress: UploadProgress) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    void runUpload(0);

    function runUpload(attempt: number): void {
      void ensureFreshAccessToken().then((sessionToken) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/transcribe/part');
        xhr.setRequestHeader('x-openminutes-upload-id', uploadId);
        xhr.setRequestHeader('x-openminutes-filename', file.name);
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
          const body =
            (xhr.response as { partId?: string; error?: { message?: string } } | null) ?? {};
          // An expired access token 401s once; refresh and resend before
          // giving up. A rejected refresh means the session is gone.
          if (attempt === 0 && xhr.status === 401) {
            void refreshAccessToken().then((fresh) => {
              if (fresh) runUpload(1);
              else {
                void handleUnauthorizedRequest();
                reject(new ApiError('auth_required', 'Please sign in to continue.'));
              }
            });
            return;
          }
          if (xhr.status >= 200 && xhr.status < 300 && body.partId) {
            resolve(body.partId);
          } else {
            reject(new ApiError('part_upload_failed', storageUploadMessage(xhr.status, body)));
          }
        };
        xhr.onerror = () => reject(new ApiError('network', 'Could not reach the server.'));
        xhr.onabort = () => reject(new ApiError('aborted', 'The upload was cancelled.'));
        xhr.send(file);
      });
    }
  });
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
  await uploadToStorage(http, path, file, onProgress);
  return path;
}

/**
 * Uploads the file to Supabase Storage in a single pass. XHR gives us upload
 * progress (fetch does not), mirroring the legacy raw-body upload below.
 */
function uploadToStorage(
  http: { url: string; publishableKey: string },
  path: string,
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    void runUpload(0);

    function runUpload(attempt: number): void {
      void ensureFreshAccessToken().then((token) => {
        if (!token) {
          reject(new ApiError('auth_required', 'Please sign in to continue.'));
          return;
        }
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${http.url}/storage/v1/object/audio-uploads/${path}`);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.setRequestHeader('apikey', http.publishableKey);
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.responseType = 'json';
        xhr.upload.onprogress = (e) => {
          if (onProgress && e.lengthComputable) {
            onProgress({ loaded: e.loaded, total: e.total });
          }
        };
        xhr.onload = () => {
          const body = xhr.response;
          if (attempt === 0 && xhr.status === 401) {
            void refreshAccessToken().then((fresh) => {
              if (fresh) runUpload(1);
              else
                reject(
                  new ApiError('auth_required', 'Your session expired. Please sign in again.'),
                );
            });
            return;
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new ApiError('storage_upload_failed', storageUploadMessage(xhr.status, body)));
          }
        };
        xhr.onerror = () => reject(new ApiError('network', 'Could not reach the server.'));
        xhr.onabort = () => reject(new ApiError('aborted', 'The upload was cancelled.'));
        xhr.send(file);
      });
    }
  });
}

export async function getJob(jobId: string): Promise<Job> {
  return jsonRequest<Job>(`/api/jobs/${encodeURIComponent(jobId)}`, {
    headers: authHeaders(),
  });
}

export async function listJobs(): Promise<JobSummary[]> {
  const data = await jsonRequest<{ jobs?: JobSummary[] }>('/api/jobs', {
    headers: authHeaders(),
  });
  return data.jobs ?? [];
}

export async function retryTranscription(jobId: string): Promise<Job> {
  return jsonRequest<Job>(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers: authHeaders(),
  });
}

export async function deleteJob(jobId: string): Promise<void> {
  await request(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
}

/** Removes one audio part from a meeting; the timeline is re-transcribed. */
export async function deleteJobPart(jobId: string, partId: string): Promise<Job> {
  return jsonRequest<Job>(
    `/api/jobs/${encodeURIComponent(jobId)}/parts/${encodeURIComponent(partId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    },
  );
}

/** Moves a part to a new start time; every part after it shifts along too. */
export async function retimeJobPart(
  jobId: string,
  partId: string,
  startOffsetMs: number,
): Promise<Job> {
  return jobMutation<Job>(
    `/api/jobs/${encodeURIComponent(jobId)}/parts/${encodeURIComponent(partId)}`,
    'PATCH',
    authHeaders(),
    { startOffsetMs },
  );
}

/** Rearranges the meeting's recordings; the meeting is re-transcribed. */
export async function reorderJobParts(jobId: string, orderedIds: string[]): Promise<Job> {
  return jobMutation<Job>(`/api/jobs/${encodeURIComponent(jobId)}/parts`, 'PATCH', authHeaders(), {
    orderedIds,
  });
}

export async function saveTranscript(
  jobId: string,
  transcript: Transcript,
  transcriptChange?: TranscriptChange,
): Promise<Job> {
  return jobMutation<Job>(`/api/jobs/${encodeURIComponent(jobId)}`, 'PATCH', authHeaders(), {
    transcript,
    ...(transcriptChange ? { transcriptChange } : {}),
  });
}

export async function renameJob(jobId: string, title: string): Promise<Job> {
  return jobMutation<Job>(`/api/jobs/${encodeURIComponent(jobId)}`, 'PATCH', authHeaders(), {
    title,
  });
}

/** Replaces the job's user-added notes (annotations pinned after paragraphs). */
export async function saveNotes(jobId: string, notes: TranscriptNote[]): Promise<Job> {
  return jobMutation<Job>(`/api/jobs/${encodeURIComponent(jobId)}`, 'PATCH', authHeaders(), {
    notes,
  });
}

export async function saveSpeakerNames(
  jobId: string,
  speakerNames: Record<string, string>,
): Promise<Job> {
  return jobMutation<Job>(`/api/jobs/${encodeURIComponent(jobId)}`, 'PATCH', authHeaders(), {
    speakerNames,
  });
}

export type GeneratedMinutes = {
  template: string;
  content: string;
  model: string;
};

export async function generateAiMinutes(
  jobId: string,
  template: string,
): Promise<GeneratedMinutes> {
  const result = await jobMutation<GeneratedMinutes>(
    `/api/jobs/${encodeURIComponent(jobId)}`,
    'POST',
    authHeaders(),
    { template },
  );
  track('minutes_generated', { jobId });
  return result;
}

/** Fetches persisted structured minutes, generating them on first request.
 * Pass regenerate: true to force a fresh LLM pass. */
export async function fetchStructuredMinutes(
  jobId: string,
  options: { regenerate?: boolean } = {},
): Promise<MeetingMinutes> {
  return jobMutation<MeetingMinutes>(
    `/api/jobs/${encodeURIComponent(jobId)}/structured-minutes`,
    'POST',
    authHeaders(),
    { regenerate: options.regenerate ?? false },
  );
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
   * unlocked for this session, or when the signed-in visitor owns the
   * workspace (see redirectTo). */
  job: Job | null;
  requiresPassword: boolean;
  /** Account mode only: whether this viewer may edit the transcript. */
  role?: 'viewer' | 'editor';
  /** Set when the visitor is the owner; they should use their own workspace. */
  redirectTo?: string;
};

export async function getSharedJob(shareToken: string): Promise<SharedJobResponse> {
  return jsonRequest<SharedJobResponse>(`/api/share/${encodeURIComponent(shareToken)}`, {
    headers: shareHeaders(shareToken),
  });
}

/** Replaces a workspace's whole editor list. The modal always sends the full
 * final list, so removals need no delete endpoint. */
export async function setShareEditors(
  jobId: string,
  editors: string[],
): Promise<{ editors: string[] }> {
  return jsonRequest<{ editors: string[] }>(
    `/api/jobs/${encodeURIComponent(jobId)}/share/editors`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ editors }),
    },
  );
}

/** Confirms a share password and remembers it for the session. */
export async function verifySharePassword(shareToken: string, password: string): Promise<void> {
  await request(`/api/share/${encodeURIComponent(shareToken)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  setSharePassword(shareToken, password);
}

export async function saveTranscriptShared(
  shareToken: string,
  transcript: Transcript,
  transcriptChange?: TranscriptChange,
): Promise<Job> {
  return jobMutation<Job>(
    `/api/share/${encodeURIComponent(shareToken)}`,
    'PATCH',
    shareHeaders(shareToken),
    {
      transcript,
      ...(transcriptChange ? { transcriptChange } : {}),
    },
  );
}

export async function renameJobShared(shareToken: string, title: string): Promise<Job> {
  return jobMutation<Job>(
    `/api/share/${encodeURIComponent(shareToken)}`,
    'PATCH',
    shareHeaders(shareToken),
    {
      title,
    },
  );
}

/** Replaces the shared workspace's user-added notes. */
export async function saveNotesShared(shareToken: string, notes: TranscriptNote[]): Promise<Job> {
  return jobMutation<Job>(
    `/api/share/${encodeURIComponent(shareToken)}`,
    'PATCH',
    shareHeaders(shareToken),
    { notes },
  );
}

export async function saveSpeakerNamesShared(
  shareToken: string,
  speakerNames: Record<string, string>,
): Promise<Job> {
  return jobMutation<Job>(
    `/api/share/${encodeURIComponent(shareToken)}`,
    'PATCH',
    shareHeaders(shareToken),
    { speakerNames },
  );
}

export async function generateAiMinutesShared(
  shareToken: string,
  template: string,
): Promise<GeneratedMinutes> {
  const result = await jobMutation<GeneratedMinutes>(
    `/api/share/${encodeURIComponent(shareToken)}`,
    'POST',
    shareHeaders(shareToken),
    { template },
  );
  track('minutes_generated', { shareToken });
  return result;
}

export async function fetchStructuredMinutesShared(
  shareToken: string,
  options: { regenerate?: boolean } = {},
): Promise<MeetingMinutes> {
  return jobMutation<MeetingMinutes>(
    `/api/share/${encodeURIComponent(shareToken)}/structured-minutes`,
    'POST',
    shareHeaders(shareToken),
    { regenerate: options.regenerate ?? false },
  );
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
  const result = await jobMutation<ShareConfigResult>(
    `/api/jobs/${encodeURIComponent(jobId)}/share`,
    'POST',
    authHeaders(),
    opts,
  );
  if (opts.enabled) track('share_created', { jobId });
  return result;
}

/* ── Billing (prepaid credits, paid in Naira via Flutterwave) ─────────── */

export type { BillingSnapshot };

export async function getBilling(refreshFx = false): Promise<BillingSnapshot> {
  const query = refreshFx ? '?refreshFx=1' : '';
  return jsonRequest<BillingSnapshot>(`/api/billing${query}`, { headers: authHeaders() });
}

export type CheckoutResult = {
  link: string;
  txRef: string;
  usdAmount: number;
  minutes: number;
  nairaAmount: number;
  fxRate: number;
};

/** Starts a Flutterwave checkout; returns the hosted payment link. */
export async function createCheckout(input: {
  bundleUsd?: number;
  usdAmount?: number;
}): Promise<CheckoutResult> {
  const result = await jobMutation<CheckoutResult>(
    '/api/billing/checkout',
    'POST',
    authHeaders(),
    input,
  );
  track('payment_initiated', {
    bundleUsd: input.bundleUsd ?? null,
    usdAmount: input.usdAmount ?? null,
  });
  return result;
}

/** Backup reconciliation: settles this account's checkouts that Flutterwave reports as paid. */
export async function resolveCheckout(): Promise<{ settled: number }> {
  const result = await jsonRequest<{ settled: number }>('/api/billing/resolve', {
    method: 'POST',
    headers: authHeaders(),
  });
  if (result.settled > 0) track('payment_completed', { settled: result.settled });
  return result;
}

/* ──────────────────────────────────────────────────────────────────────────────
 * Recording / AI Coaching
 * ────────────────────────────────────────────────────────────────────────────── */

export type SpeechmaticsTempKey = {
  tempKey: string;
  endpoint: string;
  ttlSec: number;
};

export async function getSpeechmaticsTempKey(): Promise<SpeechmaticsTempKey> {
  return jsonRequest<SpeechmaticsTempKey>('/api/record/temp-key', {
    method: 'POST',
    headers: authHeaders(),
  });
}

export type CoachingAdvice = {
  approach: string;
  suggestedQuestions: string[];
  talkingPoints: string[];
  risks: string[];
};

export async function getCoachingAdvice(goal: string, context?: string): Promise<CoachingAdvice> {
  return jsonRequest<CoachingAdvice>('/api/record/coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ goal, context }),
  });
}

export type LiveInsight = {
  id: string;
  type: 'action_item' | 'decision' | 'question' | 'commitment' | 'blocker' | 'follow_up';
  text: string;
  speaker: string | null;
  timestampMs: number;
  confidence: number;
};

export async function getLiveInsights(input: {
  transcriptChunk: string;
  previousInsights?: Array<{ type: string; text: string }>;
  meetingGoal?: string;
}): Promise<{ insights: LiveInsight[] }> {
  return jsonRequest<{ insights: LiveInsight[] }>('/api/record/insights', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(input),
  });
}
