import * as Sentry from '@sentry/react';
import posthog from 'posthog-js';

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

let posthogReady = false;
let sentryReady = false;
const completedJobs = new Set<string>();

export function initClientAnalytics(): void {
  if (POSTHOG_KEY) {
    try {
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
      posthogReady = true;
    } catch (err) {
      console.error('[analytics] posthog init failed', err);
    }
  }
  if (SENTRY_DSN) {
    try {
      Sentry.init({
        dsn: SENTRY_DSN,
        environment: import.meta.env.PROD ? 'production' : 'development',
        tracesSampleRate: 0.1,
        beforeSend(event) {
          const email = event.user?.email?.toLowerCase();
          if (email && SKIP_ACCOUNTS.has(email)) return null;
          return event;
        },
      });
      sentryReady = true;
    } catch (err) {
      console.error('[analytics] sentry init failed', err);
    }
  }
}

export function identifyUser(userId: string, email?: string | null): void {
  const skipped = email ? SKIP_ACCOUNTS.has(email.toLowerCase()) : false;
  if (posthogReady) {
    if (skipped) {
      posthog.opt_out_capturing();
    } else {
      posthog.opt_in_capturing();
      posthog.identify(userId, { email: email ?? undefined });
    }
  }
  if (sentryReady) {
    Sentry.setUser(skipped ? null : { id: userId, email: email ?? undefined });
  }
}

export function resetUser(): void {
  if (!posthogReady) return;
  posthog.reset();
}

export function track(event: string, props?: Record<string, unknown>): void {
  if (!posthogReady) return;
  posthog.capture(event, props);
}

export function trackJobCompleted(jobId: string): void {
  if (completedJobs.has(jobId)) return;
  completedJobs.add(jobId);
  track('transcription_completed', { jobId });
}
