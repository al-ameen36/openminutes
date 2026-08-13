import { createHash, timingSafeEqual } from 'node:crypto';

import { config } from './config';
import { authenticate, tryAuthenticate } from './auth';
import { sharePasswordMatches, type StoredJob } from './jobs';
import { verifySharePassword } from './supabaseStore';

const supabaseMode = config.storage.mode === 'supabase';

function shareError(code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status: 401 });
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Gates a shared-workspace write.
 *
 * Supabase mode: share rows are resolved anonymously (the row may belong to
 * any account), so the gate is a signed-in account plus the share token and
 * its password — verified against the row's stored hash in-database. The
 * signed-in-owner bypass is intentionally not available here; owners edit
 * through their /api/jobs routes.
 *
 * Local mode: owners pass with their signed-in session or the OPENMINUTES_TOKEN
 * shared secret; anyone else must send a matching share password (accounts
 * don't exist in this mode, so no login is demanded). Jobs without a password
 * stay editable by anyone who holds the link.
 */
export async function requireShareWrite(
  request: Request,
  job: StoredJob,
  shareToken: string,
): Promise<Response | null> {
  // Signed-in owner of the workspace can always edit it (local mode).
  if (!supabaseMode && job.ownerId) {
    const user = await tryAuthenticate(request);
    if (user && user.id === job.ownerId) return null;
  }

  // Legacy shared-secret owner bypass (local mode only).
  if (!supabaseMode && config.security.token) {
    const provided = request.headers.get('x-openminutes-token');
    if (provided && timingSafeEqual(digest(provided), digest(config.security.token))) {
      return null;
    }
  }

  // Editing a shared workspace always requires a real account whenever account
  // auth is enabled — even for links whose password was already unlocked.
  if (config.supabase.enabled) {
    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
  }

  // Supabase mode: the password (if any) is checked against the DB row.
  if (supabaseMode) {
    const provided = request.headers.get('x-share-password');
    if (job.shareRequiresPassword) {
      if (!provided) {
        return shareError(
          'share_password_required',
          'This workspace requires a password to edit. Send it in the x-share-password header.',
        );
      }
      if (!(await verifySharePassword(shareToken, provided))) {
        return shareError('share_password_invalid', 'The share password was rejected.');
      }
    }
    return null;
  }

  if (!job.sharePasswordHash) return null;

  const provided = request.headers.get('x-share-password');
  if (!provided) {
    return shareError(
      'share_password_required',
      'This workspace requires a password to edit. Send it in the x-share-password header.',
    );
  }
  if (!sharePasswordMatches(job.sharePasswordHash, provided)) {
    return shareError('share_password_invalid', 'The share password was rejected.');
  }
  return null;
}

/** Whether a password-protected share link is unlocked for this request.
 * Local mode compares the stored hash; supabase mode asks the database. */
export async function sharedViewAccessOk(
  job: StoredJob,
  shareToken: string,
  password: string,
): Promise<boolean> {
  if (supabaseMode) return verifySharePassword(shareToken, password);
  if (!job.sharePasswordHash) return true;
  return sharePasswordMatches(job.sharePasswordHash, password);
}
