import { requireAuth } from './auth'
import { config } from './config'
import { sharePasswordMatches, type StoredJob } from './jobs'

function shareError(code: string, message: string, status = 401): Response {
  return Response.json({ error: { code, message } }, { status })
}

/**
 * Gates a shared-workspace write. On servers with an access token configured,
 * the owner passes via that token; otherwise a share-password header must
 * match the job's configured password (jobs without a password are editable by
 * anyone holding the link).
 */
export function requireShareWrite(
  request: Request,
  job: StoredJob,
): Response | null {
  if (config.security.token) {
    const ownerDenied = requireAuth(request)
    if (!ownerDenied) return null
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