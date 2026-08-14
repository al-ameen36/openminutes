import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Central, typed access to runtime configuration. Every knob reads from the
 * environment with a documented default — see `.env.example`. Values are read
 * once at module load so the server fails fast on invalid input.
 */

function str(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for ${name}: expected a positive number, got "${raw}".`);
  }
  return Math.round(parsed);
}

/** Like `int`, but allows 0 so a knob can mean "disabled". */
function intNonNegative(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid value for ${name}: expected a non-negative number, got "${raw}".`);
  }
  return Math.round(parsed);
}

/** Supabase is wired up when the project URL and publishable key are both set. */
const supabaseEnabled = Boolean(str('SUPABASE_URL', '') && str('SUPABASE_PUBLISHABLE_KEY', ''));

/** True when jobs are durably backed by Supabase (rows + RLS) rather than the local snapshot. */
export const supabaseMode = supabaseEnabled;

export const config = {
  speechmatics: {
    apiKey: str('SPEECHMATICS_API_KEY', ''),
    /** Explicit base URL; when empty, `region` selects a known endpoint. */
    baseUrl: str('SPEECHMATICS_BASE_URL', ''),
    region: str('SPEECHMATICS_REGION', 'eu1'),
    model: str('SPEECHMATICS_MODEL', 'enhanced'),
    language: str('SPEECHMATICS_LANGUAGE', 'en'),
    /** How long to wait for a batch job before failing it as retryable. */
    pollTimeoutMs: int('SPEECHMATICS_POLL_TIMEOUT_MS', 30 * 60 * 1000),
  },
  uploads: {
    /** Upper bound for a single upload, in bytes. */
    maxBytes: int('MAX_UPLOAD_BYTES', 900 * 1024 * 1024),
  },
  storage: {
    /** Where in-progress audio files are staged before transcription. */
    dir: str('OPENMINUTES_DATA_DIR', join(tmpdir(), 'openminutes')),
    /**
     * Durable backing for job data, inferred from the env — no separate knob.
     * 'supabase' when account auth is wired up (URL + publishable key): rows
     * live in Supabase (RLS) and local jobs.json is not used. 'local'
     * otherwise: the local jobs.json snapshot.
     */
    mode: supabaseEnabled ? 'supabase' : ('local' as 'supabase' | 'local'),
  },
  security: {
    /** Shared-secret API token; empty disables auth. */
    token: str('OPENMINUTES_TOKEN', ''),
  },
  supabase: {
    /** Project URL, e.g. https://abc.supabase.co. Empty disables Supabase auth. */
    url: str('SUPABASE_URL', ''),
    /** Public publishable key (the old "anon" key). Safe to expose to the browser. */
    publishableKey: str('SUPABASE_PUBLISHABLE_KEY', ''),
    /** True when account auth is wired up (URL + publishable key both set). */
    enabled: supabaseEnabled,
  },
  jobs: {
    /** How long jobs are kept before they are pruned. */
    ttlMs: int('JOB_TTL_MS', 7 * 24 * 60 * 60 * 1000),
  },
  rateLimit: {
    /** Creating a transcription meeting (fires Speechmatics billing). */
    transcribe: {
      limit: intNonNegative('RATE_LIMIT_TRANSCRIBE', 20),
      windowMs: int('RATE_LIMIT_TRANSCRIBE_WINDOW_MS', 10 * 60 * 1000),
    },
    /** Staging audio uploads to disk. */
    upload: {
      limit: intNonNegative('RATE_LIMIT_UPLOAD', 60),
      windowMs: int('RATE_LIMIT_UPLOAD_WINDOW_MS', 10 * 60 * 1000),
    },
    /** Generating/regenerating structured minutes (OpenAI call). */
    structuredMinutes: {
      limit: intNonNegative('RATE_LIMIT_STRUCTURED_MINUTES', 30),
      windowMs: int('RATE_LIMIT_STRUCTURED_MINUTES_WINDOW_MS', 10 * 60 * 1000),
    },
    /** Verifying a share password (bcrypt work per attempt). */
    shareVerify: {
      limit: intNonNegative('RATE_LIMIT_SHARE_VERIFY', 30),
      windowMs: int('RATE_LIMIT_SHARE_VERIFY_WINDOW_MS', 10 * 60 * 1000),
    },
    /** Generating/regenerating minutes from a shared workspace (OpenAI call). */
    shareStructuredMinutes: {
      limit: intNonNegative('RATE_LIMIT_SHARE_STRUCTURED_MINUTES', 30),
      windowMs: int('RATE_LIMIT_SHARE_STRUCTURED_MINUTES_WINDOW_MS', 10 * 60 * 1000),
    },
    /** Retrying a failed job (re-runs Speechmatics billing). */
    retry: {
      limit: intNonNegative('RATE_LIMIT_RETRY', 10),
      windowMs: int('RATE_LIMIT_RETRY_WINDOW_MS', 10 * 60 * 1000),
    },
  },
  openai: {
    /** API key for the OpenAI-compatible endpoint; empty disables AI minutes. */
    apiKey: str('OPENAI_API_KEY', ''),
    /** Base URL of the OpenAI-compatible chat completions API. */
    baseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
    /** Model id sent to the chat completions endpoint. */
    model: str('OPENAI_MODEL', 'gpt-4o-mini'),
  },
};
