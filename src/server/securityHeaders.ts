import { config } from './config';

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** The PostHog assets host that serves the config/flags JS bundle, derived
 * from the configured API host (https://us.i.posthog.com →
 * https://us-assets.i.posthog.com). The SDK loads that bundle with a script
 * tag and fetches its config from the same host, so both script-src and
 * connect-src must allow it. */
function posthogAssetsOrigin(host: string): string | null {
  const origin = originOf(host);
  if (!origin) return null;
  const url = new URL(origin);
  const match = /^([a-z0-9-]+)\.i\.posthog\.com$/i.exec(url.hostname);
  if (!match) return null;
  url.hostname = `${match[1]}-assets.i.posthog.com`;
  return url.origin;
}

export function buildSecurityHeaders(): Record<string, string> {
  const connectSrc = ["'self'"];
  for (const value of [
    config.supabase.url,
    config.observability.posthogHost,
    config.observability.sentryDsn,
    // Real-time recording streams mic audio straight from the browser to the
    // configured Speechmatics RT endpoint.
    config.speechmatics.rtEndpoint,
    'https://unpkg.com',
  ]) {
    const origin = originOf(value);
    if (origin) connectSrc.push(origin);
  }

  const assetsOrigin = posthogAssetsOrigin(config.observability.posthogHost);
  const scriptSrc = ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"];
  if (assetsOrigin) {
    connectSrc.push(assetsOrigin);
    scriptSrc.push(assetsOrigin);
  }

  // Avatar images served by the OAuth providers Supabase can sign in with.
  const avatarImgSrc = [
    'https://lh3.googleusercontent.com',
    'https://avatars.githubusercontent.com',
  ];

  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      `script-src ${scriptSrc.join(' ')}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: ${avatarImgSrc.join(' ')}`,
      "font-src 'self' data:",
      `connect-src ${connectSrc.join(' ')}`,
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Microphone stays allowed for same-origin use — the record page needs it.
    'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self), payment=(), usb=()',
  };
}

export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(buildSecurityHeaders())) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
