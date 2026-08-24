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

/** Float in [0,1], used for sampling rates. */
function float(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new Error(`Invalid value for ${name}: expected a number in [0,1], got "${raw}".`);
  }
  return parsed;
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

/** A positive number, or null when unset/empty (used for optional knobs). */
function intNullable(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for ${name}: expected a positive number, got "${raw}".`);
  }
  return Math.round(parsed);
}

/** Parses a "$USD:minutes" bundle list like "2:60,4:120,6:180", sorted by price. */
function bundleList(name: string, fallback: string): { usd: number; minutes: number }[] {
  const raw = process.env[name];
  const source = raw === undefined || raw === '' ? fallback : raw;
  const entries: { usd: number; minutes: number }[] = [];
  for (const part of source.split(',')) {
    const [usdRaw, minutesRaw] = part.split(':');
    const usd = Number(usdRaw);
    const minutes = Number(minutesRaw);
    if (!Number.isFinite(usd) || usd <= 0 || !Number.isInteger(minutes) || minutes <= 0) {
      throw new Error(`Invalid value for ${name}: expected "usd:minutes" entries, got "${part}".`);
    }
    entries.push({ usd, minutes });
  }
  return entries.sort((a, b) => a.usd - b.usd);
}

const supabaseEnabled = Boolean(str('SUPABASE_URL', '') && str('SUPABASE_PUBLISHABLE_KEY', ''));

/** True when jobs are durably backed by Supabase (rows + RLS) rather than the local snapshot. */
export const supabaseMode = supabaseEnabled;

/**
 * Where this deployment runs: 'test' (local/dev — everything free, no
 * analytics), 'beta' (billing enforced with a trial and test-mode payments),
 * or 'live' (production — real payments). Unknown values are rejected at boot.
 */
const deploymentType = (() => {
  const raw = str('DEPLOYMENT_TYPE', 'test');
  if (raw !== 'test' && raw !== 'beta' && raw !== 'live') {
    throw new Error(
      `Invalid value for DEPLOYMENT_TYPE: expected "test", "beta" or "live", got "${raw}".`,
    );
  }
  return raw as 'test' | 'beta' | 'live';
})();

// The SECURITY DEFINER billing/share RPCs are revoked from the published anon
// key (migration 0014) and must be called with the secret key.
if (supabaseEnabled && !str('SUPABASE_SECRET_KEY', '')) {
  throw new Error(
    'SUPABASE_SECRET_KEY is required in Supabase mode: the billing and share RPCs ' +
      'are no longer executable by the anon key.',
  );
}

export const config = {
  deployment: {
    /** test | beta | live — the mode this server is running in. */
    type: deploymentType,
    /** Billing is enforced in every mode except test. */
    billingEnabled: deploymentType !== 'test',
    /** Free minutes granted to a brand-new account on first use; 0 disables the trial. */
    freeTrialMinutes: deploymentType === 'test' ? 0 : intNonNegative('FREE_TRIAL_MINUTES', 60),
    /** Sentry + PostHog are wired in every mode except test. */
    analyticsEnabled: deploymentType !== 'test',
  },
  app: {
    /** Public origin used to build absolute redirect URLs (e.g. the Flutterwave
     * redirect_url). Falls back to per-request origin when empty. */
    baseUrl: str('APP_BASE_URL', ''),
  },
  speechmatics: {
    apiKey: str('SPEECHMATICS_API_KEY', ''),
    /** Explicit base URL; when empty, `region` selects a known endpoint. */
    baseUrl: str('SPEECHMATICS_BASE_URL', ''),
    region: str('SPEECHMATICS_REGION', 'eu1'),
    model: str('SPEECHMATICS_MODEL', 'enhanced'),
    language: str('SPEECHMATICS_LANGUAGE', 'en'),
    /** How long to wait for a batch job before failing it as retryable. */
    pollTimeoutMs: int('SPEECHMATICS_POLL_TIMEOUT_MS', 30 * 60 * 1000),
    /** Real-time transcription endpoint (global or regional). */
    rtEndpoint: str('SPEECHMATICS_RT_ENDPOINT', 'wss://global.rt.speechmatics.com/v2'),
    /** TTL for generated temp keys (seconds). */
    rtTempKeyTtlSec: int('SPEECHMATICS_RT_TEMP_KEY_TTL_SEC', 3600),
    /** Temp-key service; overridable so a network that cannot reach
     * mp.speechmatics.com directly can point at a proxy. */
    mpBaseUrl: str('SPEECHMATICS_MP_BASE_URL', 'https://mp.speechmatics.com'),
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
  cron: {
    /** Secret guarding scheduled sweeps; empty disables them. */
    secret: str('CRON_SECRET', ''),
  },
  supabase: {
    /** Project URL, e.g. https://abc.supabase.co. Empty disables Supabase auth. */
    url: str('SUPABASE_URL', ''),
    /** Public publishable key (the old "anon" key). Safe to expose to the browser. */
    publishableKey: str('SUPABASE_PUBLISHABLE_KEY', ''),
    /** Server-only secret key (sb_secret_…). Sent on the `apikey` header to
     * PostgREST/Storage; supabase-js also mirrors it to `Authorization`. Empty
     * falls back to the recorded owner access token for background job writes. */
    secretKey: str('SUPABASE_SECRET_KEY', ''),
    enabled: supabaseEnabled,
  },
  jobs: {
    /** How long jobs are kept before they are pruned. */
    ttlMs: int('JOB_TTL_MS', 7 * 24 * 60 * 60 * 1000),
    /** In-flight jobs older than this at boot are orphans of a dead process. */
    staleGraceMs: int('STALE_JOB_GRACE_MS', 5 * 60 * 1000),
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
    /** Issuing a Flutterwave checkout link. */
    billing: {
      limit: intNonNegative('RATE_LIMIT_BILLING', 10),
      windowMs: int('RATE_LIMIT_BILLING_WINDOW_MS', 10 * 60 * 1000),
    },
  },
  observability: {
    /** Error tracking (server-side). Empty disables Sentry. */
    sentryDsn: str('SENTRY_DSN', ''),
    sentryEnvironment: str('SENTRY_ENVIRONMENT', process.env.NODE_ENV ?? 'production'),
    sentryTracesSampleRate: float('SENTRY_TRACES_SAMPLE_RATE', 0.1),
    /** PostHog ingestion host; also wired into the CSP connect-src. */
    posthogHost: str('POSTHOG_HOST', 'https://us.i.posthog.com'),
  },
  analytics: {
    /** Emails (comma-separated, case-insensitive) excluded from Sentry +
     * PostHog events — used for test/dev accounts so they don't burn quota. */
    skipAccounts: str('ANALYTICS_SKIP_ACCOUNTS', '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  },
  openai: {
    /** API key for the OpenAI-compatible endpoint; empty disables AI minutes. */
    apiKey: str('OPENAI_API_KEY', ''),
    /** Base URL of the OpenAI-compatible chat completions API. */
    baseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
    /** Model id sent to the chat completions endpoint. */
    model: str('OPENAI_MODEL', 'gpt-4o-mini'),
  },
  flutterwave: {
    /** Server-side secret key; empty disables payments. */
    secretKey: str('FLUTTERWAVE_SECRET_KEY', ''),
    /** Shared secret sent by Flutterwave in the `verif-hash` webhook header. */
    webhookSecretHash: str('FLUTTERWAVE_WEBHOOK_SECRET_HASH', ''),
    /** True when payments can be accepted: billing is on AND a secret key is set. */
    enabled:
      deploymentType !== 'test' && Boolean(str('FLUTTERWAVE_SECRET_KEY', '') && supabaseEnabled),
    /** Prepaid credits per 1 USD of a top-up ($2/hour → 30 minutes per dollar). */
    creditsPerUsd: int('FLUTTERWAVE_CREDITS_PER_USD', 30),
    /** Preset top-ups as "$USD:minutes", comma-separated, e.g. "2:60,4:120,6:180". */
    bundlesUsd: bundleList('FLUTTERWAVE_BUNDLES_USD', '2:60,4:120,6:180'),
    /** Flat prepaid credits consumed per LLM structured-minutes run. */
    aiRunCredits: int('FLUTTERWAVE_AI_RUN_CREDITS', 9),
    /** Smallest custom top-up allowed, in USD. */
    minPurchaseUsd: int('FLUTTERWAVE_MIN_PURCHASE_USD', 2),
    /** Naira added to the daily Flutterwave rate to absorb conversion swings. */
    fxMarginNgn: int('FLUTTERWAVE_FX_MARGIN_NGN', 50),
    /**
     * Pinned USD->NGN rate that overrides the daily Flutterwave fetch. Set
     * when a deployment uses test-mode keys: Flutterwave's sandbox returns a
     * ~1:1 stub rate that would otherwise show wildly wrong Naira pricing.
     */
    fxOverrideNgn: intNullable('FLUTTERWAVE_FX_OVERRIDE_NGN'),
    /** Every checkout is charged in Naira, priced from the USD catalog. */
    currency: 'NGN' as const,
  },
};
