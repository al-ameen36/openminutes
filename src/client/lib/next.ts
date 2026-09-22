/**
 * Accepts only a same-origin local path for post-auth redirects. The raw
 * `?next=` value is attacker-controlled; a bare startsWith('/') check would
 * let `//evil.com` (or `/\\evil.com`, which browsers normalize) bounce the
 * user off-site. Rebuilds against the origin so every trick fails at once.
 */
export function safeLocalNext(raw: unknown, origin: string): string | null {
  if (typeof raw !== 'string') return null;
  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (url.pathname === '/' || url.pathname.startsWith('/sign-in')) return null;
  return url.pathname + url.search;
}

export function oauthRedirectTarget(rawNext: unknown, origin: string): string {
  const url = new URL('/sign-in', origin);
  const target = safeLocalNext(rawNext, origin);
  if (target) url.searchParams.set('next', target);
  return url.toString();
}
