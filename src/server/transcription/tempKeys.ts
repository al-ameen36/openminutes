import { config } from '../config';

/**
 * Temp keys are minted against the management plane documented at
 * https://docs.speechmatics.com/introduction/authentication — there is no
 * regional alternative host.
 */
const REQUEST_TIMEOUT_MS = 15_000;
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAY_MS = 500;

export type TempKeyErrorCode = 'provider_error' | 'network_error';

export class TempKeyError extends Error {
  constructor(
    readonly code: TempKeyErrorCode,
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = 'TempKeyError';
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestTempKey(): Promise<Response> {
  return fetch(`${config.speechmatics.mpBaseUrl}/v1/api_keys?type=rt`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.speechmatics.apiKey}`,
    },
    body: JSON.stringify({ ttl: config.speechmatics.rtTempKeyTtlSec }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

function reasonFrom(detail: string): string {
  const reason = detail.replace(/\s+/g, ' ').trim().slice(0, 140);
  return reason ? `: ${reason}` : '.';
}

/**
 * Mint a short-lived RT key. One retry absorbs transient network blips and
 * provider 429/5xx — a user pressing "record" should not fail on a single
 * hiccup — while every attempt stays time-boxed so the request never hangs.
 * Client errors (401/403/…) fail immediately: retrying cannot fix auth.
 */
export async function mintTempKey(): Promise<string> {
  let lastNetworkError: unknown = null;
  let lastStatus = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(RETRY_DELAY_MS);
    try {
      const res = await requestTempKey();

      if (res.ok) {
        const data = (await res.json().catch(() => null)) as { key_value?: string } | null;
        if (data?.key_value) return data.key_value;
        throw new TempKeyError(
          'provider_error',
          'Invalid response from transcription provider.',
          502,
        );
      }

      lastStatus = res.status;
      if (!RETRYABLE_STATUS.has(res.status)) {
        const detail = await res.text().catch(() => '');
        console.error(`[record] Speechmatics temp key HTTP ${res.status}: ${detail.slice(0, 500)}`);
        throw new TempKeyError(
          'provider_error',
          `Could not create a transcription session (HTTP ${res.status})${reasonFrom(detail)}`,
          502,
        );
      }
    } catch (err) {
      if (err instanceof TempKeyError) throw err;
      lastNetworkError = err;
    }
  }

  if (lastStatus) {
    throw new TempKeyError(
      'provider_error',
      `Could not create a transcription session (HTTP ${lastStatus}).`,
      502,
    );
  }
  const cause =
    lastNetworkError instanceof Error && lastNetworkError.cause instanceof Error
      ? ` (${lastNetworkError.cause.message})`
      : '';
  throw new TempKeyError(
    'network_error',
    `Could not reach the transcription provider${cause}. Check the server's network connection.`,
    500,
  );
}
