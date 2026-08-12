import { createHash, timingSafeEqual } from 'node:crypto'

import { config } from './config'

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

function authError(code: string, message: string) {
  return Response.json({ error: { code, message } }, { status: 401 })
}

/**
 * Guards an API handler with the shared-secret token. Returns an error
 * Response to short-circuit, or null when the request is allowed.
 * Auth is disabled when OPENMINUTES_TOKEN is empty.
 */
export function requireAuth(request: Request): Response | null {
  const token = config.security.token
  if (!token) return null
  const provided = request.headers.get('x-openminutes-token')
  if (!provided) {
    return authError(
      'auth_required',
      'This server requires an access token. Send it in the x-openminutes-token header.',
    )
  }
  if (!timingSafeEqual(digest(provided), digest(token))) {
    return authError('auth_invalid', 'The access token was rejected.')
  }
  return null
}