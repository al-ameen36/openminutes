import { createHash, timingSafeEqual } from 'node:crypto'

import { config } from './config'
import { tryAuthenticate } from './auth'
import { sharePasswordMatches, type StoredJob } from './jobs'

function shareError(code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status: 401 })
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

/**
 * Gates a shared-workspace write. Owners pass with their signed-in session, or
 * (on legacy servers) the OPENMINUTES_TOKEN shared secret; anyone else must
 * send a matching share password. Jobs without a password stay editable by
 * anyone who holds the link.
 */
export async function requireShareWrite(
  request: Request,
  job: StoredJob,
): Promise<Response | null> {
  // Signed-in owner of the workspace can always edit it.
  if (job.ownerId) {
    const user = await tryAuthenticate(request)
    if (user && user.id === job.ownerId) return null
  }

  // Legacy shared-secret owner bypass.
  if (config.security.token) {
    const provided = request.headers.get('x-openminutes-token')
    if (
      provided &&
      timingSafeEqual(digest(provided), digest(config.security.token))
    ) {
      return null
    }
  }

  if (!job.sharePasswordHash) return null

  const provided = request.headers.get('x-share-password')
  if (!provided) {
    return shareError(
      'share_password_required',
      'This workspace requires a password to edit. Send it in the x-share-password header.',
    )
  }
  if (!sharePasswordMatches(job.sharePasswordHash, provided)) {
    return shareError(
      'share_password_invalid',
      'The share password was rejected.',
    )
  }
  return null
}