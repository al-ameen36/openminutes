import { createFileRoute } from '@tanstack/react-router';

import { getJobByShareToken, toPublicJob, type StoredJob } from '~/server/jobs';
import {
  generateTemplateMinutes,
  patchJob,
  type PatchBody,
  validatePatch,
} from '~/server/jobActions';
import { requireShareWrite, sharedViewAccessOk } from '~/server/share';
import { tryAuthenticate, type AuthUser } from '~/server/auth';
import { config, supabaseMode } from '~/server/config';
import { getShareOwner } from '~/server/billing';
import { isShareEditor, writeSharedJob, sharedJobFromRpc } from '~/server/supabaseStore';
import { enforceRateLimit, shareRateLimitKey } from '~/server/rateLimit';
import { apiError, notTranscribed, readJson, shareNotFound } from '~/server/http';

export const Route = createFileRoute('/api/share/$token')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        // Viewing a shared workspace requires a signed-in account; anonymous
        // visitors get a sign-in prompt instead of any workspace data.
        let viewer: AuthUser | null = null;
        if (supabaseMode) {
          viewer = await tryAuthenticate(request);
          if (!viewer) {
            return apiError(401, 'auth_required', 'Sign in to view this shared workspace.');
          }
        }

        const job = await getJobByShareToken(params.token);
        if (!job) return shareNotFound();

        // The owner has their own copy of this workspace; bounce them there
        // instead of rendering the visitor view of their own meeting.
        if (viewer && viewer.id) {
          const ownerId = await getShareOwner(params.token);
          if (ownerId === viewer.id) {
            return Response.json({
              job: null,
              requiresPassword: false,
              redirectTo: `/workspace/${job.id}`,
            });
          }
        }

        const requiresPassword = Boolean(job.shareRequiresPassword ?? job.sharePasswordHash);
        const unlocked =
          !requiresPassword ||
          (await sharedViewAccessOk(
            job,
            params.token,
            request.headers.get('x-share-password') ?? '',
          ));
        // A failed password attempt is a brute-force probe: cap guesses without
        // throttling the client's successful 10s polling. Only failed checks
        // consume the limiter, so an unlocked session polls freely.
        if (requiresPassword && !unlocked) {
          const limited = enforceRateLimit(
            shareRateLimitKey(params.token, request),
            config.rateLimit.shareVerify,
          );
          if (limited) return limited;
          return Response.json({ job: null, requiresPassword: true });
        }

        // Editors can correct the transcript through this link; everyone else
        // gets a read-only view.
        const role = viewer && (await isShareEditor(job.id, viewer.email)) ? 'editor' : 'viewer';

        return Response.json({
          job: toPublicJob(job, { hideEditorEmails: true }),
          requiresPassword,
          ...(supabaseMode ? { role } : {}),
        });
      },
      PATCH: async ({ params, request }) => {
        return handleWrite(params.token, request, async (job) => {
          const body = await readJson<PatchBody>(request);
          if (!body) return apiError(400, 'invalid_body', 'Could not read the request body.');

          // Supabase mode: the row belongs to another account, so the patch is
          // applied in-database under the share token + password.
          if (supabaseMode) {
            const validated = validatePatch(body);
            if (!validated.ok) return validated.response;

            // The share surface is transcript corrections only now; titles,
            // speakers and notes belong to the owner's own workspace view.
            if (
              validated.value.title != null ||
              validated.value.speakerNames != null ||
              validated.value.notes != null
            ) {
              return apiError(
                403,
                'owner_only',
                'Only transcript corrections are allowed through this link.',
              );
            }

            if (validated.value.transcript == null || job.status !== 'completed') {
              return notTranscribed();
            }

            const changes = { ...validated.value } as Record<string, unknown>;
            // The SQL write records who made the transcript change and when.
            const editor = await tryAuthenticate(request);
            changes.transcriptEdit = {
              by: editor?.email ?? null,
              at: new Date().toISOString(),
            };
            // A corrected transcript invalidates existing structured minutes,
            // matching the owner path (updateJobTranscript).
            if (job.structuredMinutes) changes.structuredMinutesStale = true;

            const updated = await writeSharedJob(
              params.token,
              request.headers.get('x-share-password'),
              changes,
            );
            if (!updated) {
              return apiError(
                500,
                'share_write_failed',
                'The shared workspace could not be updated.',
              );
            }
            // Normalize the SQL result to the same public shape as the GET
            // path, with editor emails hidden from share consumers.
            const saved = sharedJobFromRpc(updated);
            if (!saved) {
              return apiError(
                500,
                'share_write_failed',
                'The shared workspace could not be updated.',
              );
            }
            return Response.json(toPublicJob(saved, { hideEditorEmails: true }));
          }

          const editor = (await tryAuthenticate(request))?.email ?? null;
          const result = patchJob(job, body, editor, { hideEditorEmails: true });
          return result.ok ? Response.json(result.value) : result.response;
        });
      },
      POST: async ({ params, request }) => {
        const limited = enforceRateLimit(
          shareRateLimitKey(params.token, request),
          config.rateLimit.shareStructuredMinutes,
        );
        if (limited) return limited;

        // Template minutes are an owner feature now: the share surface carries
        // the transcript, not document generation.
        if (supabaseMode) {
          return apiError(
            403,
            'owner_only',
            'Generating minutes is available to the workspace owner.',
          );
        }

        return handleWrite(params.token, request, async (job) => {
          if (job.status !== 'completed') {
            return notTranscribed();
          }

          const body = await readJson<{ template?: string }>(request);
          if (!body) return apiError(400, 'invalid_body', 'Could not read the request body.');

          const result = await generateTemplateMinutes(job, body.template ?? 'formal');
          return result.ok ? Response.json(result.value) : result.response;
        });
      },
    },
  },
});

/** Resolves the job for a share token, gates writes, and runs the handler. */
async function handleWrite(
  token: string,
  request: Request,
  run: (job: StoredJob) => Promise<Response>,
): Promise<Response> {
  const job = await getJobByShareToken(token);
  if (!job) return shareNotFound();

  const denied = await requireShareWrite(request, job, token);
  if (denied instanceof Response) {
    // A rejected write (wrong/missing password, rejected account) is the
    // brute-force path, so failed gates consume the verify limiter while
    // successful writes never do.
    const limited = enforceRateLimit(
      shareRateLimitKey(token, request),
      config.rateLimit.shareVerify,
    );
    if (limited) return limited;
    return denied;
  }

  return run(job);
}
