import { describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  supabase: { url: 'https://proj.supabase.co' },
  observability: {
    posthogHost: 'https://us.i.posthog.com',
    sentryDsn: 'https://abc@ingest.sentry.io/1',
  },
  speechmatics: { rtEndpoint: 'wss://global.rt.speechmatics.com/v2' },
}));

vi.mock('~/server/config', () => ({ config }));

import { buildSecurityHeaders, withSecurityHeaders } from './securityHeaders';

describe('buildSecurityHeaders', () => {
  it('disallows framing and content-type sniffing', () => {
    const headers = buildSecurityHeaders();
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
  });

  it('sets a long HSTS policy', () => {
    expect(buildSecurityHeaders()['Strict-Transport-Security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
  });

  it('adds the PostHog ingest host and its assets origin to connect-src', () => {
    const csp = buildSecurityHeaders()['Content-Security-Policy'];
    expect(csp).toContain('https://us.i.posthog.com');
    expect(csp).toContain('https://us-assets.i.posthog.com');
  });

  it('allows script-src to load the PostHog assets bundle', () => {
    const csp = buildSecurityHeaders()['Content-Security-Policy'];
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'");
    expect(csp).toContain('https://us-assets.i.posthog.com');
  });

  it('adds the Supabase and Sentry origins to connect-src', () => {
    const csp = buildSecurityHeaders()['Content-Security-Policy'];
    expect(csp).toContain('https://proj.supabase.co');
    expect(csp).toContain('https://ingest.sentry.io');
  });

  it('allows the Speechmatics RT websocket in connect-src', () => {
    const csp = buildSecurityHeaders()['Content-Security-Policy'];
    expect(csp).toContain('wss://global.rt.speechmatics.com');
  });

  it('keeps the microphone usable for same-origin live recording', () => {
    const policy = buildSecurityHeaders()['Permissions-Policy'];
    expect(policy).toContain('microphone=(self)');
    expect(policy).not.toContain('microphone=()');
  });

  it('skips a non-posthog assets host', () => {
    config.observability.posthogHost = 'https://events.example.com';
    const csp = buildSecurityHeaders()['Content-Security-Policy'];
    expect(csp).not.toContain('-assets.');
  });
});

describe('withSecurityHeaders', () => {
  it('attaches the security headers to a response', () => {
    const res = withSecurityHeaders(Response.json({ ok: true }));
    expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=31536000');
  });

  it('preserves the status code and body', async () => {
    const res = withSecurityHeaders(new Response('boom', { status: 503 }));
    expect(res.status).toBe(503);
    expect(await res.text()).toBe('boom');
  });
});
