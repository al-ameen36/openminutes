const POSTHOG_KEY = (import.meta.env.VITE_POSTHOG_KEY as string | undefined) ?? '';
const POSTHOG_HOST =
  (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? 'https://us.i.posthog.com';
const SENTRY_DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? '';
const SKIP_ACCOUNTS = new Set(
  ((import.meta.env.VITE_ANALYTICS_SKIP_ACCOUNTS as string | undefined) ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);

type PosthogClient = typeof import('posthog-js').default;
type SentryClient = typeof import('@sentry/react');

let posthog: PosthogClient | null = null;
let sentry: SentryClient | null = null;
let ready = false;

const pendingEvents: { event: string; props?: Record<string, unknown> }[] = [];
let pendingIdentity: { userId: string; email?: string | null } | null = null;
const completedJobs = new Set<string>();
/** Bound the pre-init queue in case the SDK bundle never loads. */
const MAX_PENDING_EVENTS = 100;
/** Bound the completed-job dedupe set for a long-lived tab. */
const MAX_COMPLETED_JOBS = 1000;

/**
 * Loads the analytics SDKs on demand so posthog-js and the Sentry browser
 * bundle are not part of the first-paint entry chunk. Events and identity
 * are queued until the loaded SDK is ready. Skipped entirely in 'test'
 * deployments (local/dev), and when the matching key/DSN is not set.
 */
export function initClientAnalytics(deploymentType: string): void {
  const loadPosthog = deploymentType !== 'test' && Boolean(POSTHOG_KEY);
  const loadSentry = deploymentType !== 'test' && Boolean(SENTRY_DSN);
  if (!loadPosthog && !loadSentry) return;

  void (async () => {
    try {
      const [posthogMod, sentryMod] = await Promise.all([
        loadPosthog ? import('posthog-js') : Promise.resolve(null),
        loadSentry ? import('@sentry/react') : Promise.resolve(null),
      ]);
      if (posthogMod) {
        posthog = posthogMod.default;
        posthog.init(POSTHOG_KEY, {
          api_host: POSTHOG_HOST,
          autocapture: false,
          before_send: (event) => {
            if (!event) return event;
            const email =
              (
                event.properties as { $set?: { email?: string } } | undefined
              )?.$set?.email?.toLowerCase() ?? '';
            if (email && SKIP_ACCOUNTS.has(email)) return null;
            return event;
          },
        });
      }
      if (sentryMod) {
        sentry = sentryMod;
        sentry.init({
          dsn: SENTRY_DSN,
          environment: import.meta.env.PROD ? 'production' : 'development',
          tracesSampleRate: 0.1,
          beforeSend(event) {
            const email = event.user?.email?.toLowerCase();
            if (email && SKIP_ACCOUNTS.has(email)) return null;
            return event;
          },
        });
      }
      ready = true;
      if (pendingIdentity) applyIdentify(pendingIdentity.userId, pendingIdentity.email);
      for (const queued of pendingEvents) capture(queued.event, queued.props);
      pendingEvents.length = 0;
      pendingIdentity = null;
    } catch (err) {
      console.error('[analytics] init failed', err);
    }
  })();
}

function capture(event: string, props?: Record<string, unknown>): void {
  posthog?.capture(event, props);
}

function applyIdentify(userId: string, email?: string | null): void {
  const skipped = email ? SKIP_ACCOUNTS.has(email.toLowerCase()) : false;
  if (posthog) {
    if (skipped) {
      posthog.opt_out_capturing();
    } else {
      posthog.opt_in_capturing();
      posthog.identify(userId, { email: email ?? undefined });
    }
  }
  if (sentry) {
    sentry.setUser(skipped ? null : { id: userId, email: email ?? undefined });
  }
}

export function identifyUser(userId: string, email?: string | null): void {
  if (!ready) {
    pendingIdentity = { userId, email };
    return;
  }
  applyIdentify(userId, email);
}

export function resetUser(): void {
  if (!ready) {
    pendingIdentity = null;
    return;
  }
  posthog?.reset();
  // Sentry keeps the identified user attached to later captures until told
  // otherwise — clear it on sign-out so post-logout errors aren't attributed
  // to the previous account.
  sentry?.setUser(null);
}

export function track(event: string, props?: Record<string, unknown>): void {
  if (!ready) {
    if (pendingEvents.length < MAX_PENDING_EVENTS) pendingEvents.push({ event, props });
    return;
  }
  capture(event, props);
}

export function trackJobCompleted(jobId: string): void {
  if (completedJobs.has(jobId)) return;
  // Evict the oldest completed id rather than stopping tracking or growing the
  // set without bound for the life of the tab.
  if (completedJobs.size >= MAX_COMPLETED_JOBS) {
    const oldest = completedJobs.values().next().value;
    if (oldest !== undefined) completedJobs.delete(oldest);
  }
  completedJobs.add(jobId);
  track('transcription_completed', { jobId });
}
