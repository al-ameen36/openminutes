import * as Sentry from '@sentry/node';

import { config } from './config';

let ready = false;

try {
  if (config.observability.sentryDsn) {
    Sentry.init({
      dsn: config.observability.sentryDsn,
      environment: config.observability.sentryEnvironment,
      tracesSampleRate: config.observability.sentryTracesSampleRate,
    });
    ready = true;
  }
} catch (err) {
  console.error('[sentry] init failed:', err);
}

export function captureServerError(err: unknown): void {
  if (!ready) return;
  if (err instanceof Error && err.name === 'AbortError') return;
  Sentry.captureException(err);
}
