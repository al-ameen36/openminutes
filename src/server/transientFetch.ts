/**
 * Node's global fetch (undici) throws `TypeError: fetch failed` on
 * network-level failures — connection refused/reset, DNS, TLS. The server's
 * first outbound request after a cold start can hit one while the connection
 * warms up, which surfaced as `auth_unavailable` / "fetch failed" on the first
 * page load until the client retried on a later visit. This wrapper retries
 * exactly those transient failures with a short backoff; anything that
 * produced a response (even a 5xx) and any deliberate abort pass through
 * untouched, so callers' retry/error semantics stay intact.
 */

const RETRY_DELAYS_MS = [150, 300, 600];

function isRetryableNetworkError(err: unknown): boolean {
  if (!(err instanceof TypeError)) return false;
  const cause = (err as { cause?: { code?: string } }).cause;
  if (!cause) return false;
  if (cause.code === 'AbortError' || cause.code === 'UND_ERR_ABORTED') return false;
  return true;
}

export async function transientFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0 && init?.signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }
    try {
      return await fetch(input, init);
    } catch (err) {
      lastError = err;
      if (init?.signal?.aborted || !isRetryableNetworkError(err)) throw err;
      if (attempt < RETRY_DELAYS_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
    }
  }
  throw lastError;
}
