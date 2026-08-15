/** A JSON error response in the app's shared `{ error: { code, message } }` shape. */
export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** Parses a request body as JSON, or null when it isn't valid JSON. */
export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/** 404 for an owner job/workspace that no longer exists. */
export function notFound(): Response {
  return apiError(
    404,
    'not_found',
    'This job no longer exists. It may have expired or been removed.',
  );
}

/** 404 for a share link that is invalid or has been disabled. */
export function shareNotFound(): Response {
  return apiError(
    404,
    'share_not_found',
    'This share link is invalid or sharing has been turned off for this workspace.',
  );
}

/** 409 for acting on a job that hasn't finished transcribing yet. */
export function notTranscribed(): Response {
  return apiError(409, 'not_transcribed', 'This job has not finished transcribing yet.');
}

/** Whether the request body asked for a fresh structured-minutes pass. */
export async function readRegenerateFlag(request: Request): Promise<boolean> {
  const body = await readJson<{ regenerate?: boolean }>(request);
  return body?.regenerate === true;
}
