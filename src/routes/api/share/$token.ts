import { createFileRoute } from '@tanstack/react-router';

import type { Transcript } from '~/shared/types';
import { getJobByShareToken, toPublicJob, type StoredJob } from '~/server/jobs';
import { validatePatch, generateTemplateMinutes, patchJob } from '~/server/jobActions';
import { requireShareWrite, sharedViewAccessOk } from '~/server/share';
import { tryAuthenticate } from '~/server/auth';
import { config } from '~/server/config';
import { writeSharedJob } from '~/server/supabaseStore';
import { apiError, notTranscribed, shareNotFound } from '~/server/http';

const supabaseMode = config.storage.mode === 'supabase';

export const Route = createFileRoute('/api/share/$token')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const job = await getJobByShareToken(params.token);
        if (!job) return shareNotFound();

        const requiresPassword = Boolean(job.shareRequiresPassword ?? job.sharePasswordHash);
        const unlocked =
          !requiresPassword ||
          (await sharedViewAccessOk(
            job,
            params.token,
            request.headers.get('x-share-password') ?? '',
          ));
        // When the link is password-protected and the password isn't (yet)
        // unlocked for this session, no workspace data leaves the server.
        if (requiresPassword && !unlocked) {
          return Response.json({ job: null, requiresPassword: true });
        }

        return Response.json({
          job: toPublicJob(job),
          requiresPassword,
        });
      },
      PATCH: async ({ params, request }) => {
        return handleWrite(params.token, request, async (job) => {
          let body: {
            transcript?: Transcript;
            title?: string;
            speakerNames?: Record<string, string>;
          };
          try {
            body = (await request.json()) as {
              transcript?: Transcript;
              title?: string;
              speakerNames?: Record<string, string>;
            };
          } catch {
            return apiError(400, 'invalid_body', 'Could not read the request body.');
          }

          // Supabase mode: the row belongs to another account, so the patch is
          // applied in-database under the share token + password.
          if (supabaseMode) {
            const validated = validatePatch(body);
            if (!validated.ok) return validated.response;
            if (validated.value.transcript != null && job.status !== 'completed') {
              return notTranscribed();
            }
            const changes = { ...validated.value } as Record<string, unknown>;
            // The SQL write records who made the transcript change and when.
            if (changes.transcript) {
              const editor = await tryAuthenticate(request);
              changes.transcriptEdit = {
                by: editor?.email ?? null,
                at: new Date().toISOString(),
              };
            }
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
            return Response.json(updated);
          }

          const editor = (await tryAuthenticate(request))?.email ?? null;
          const result = patchJob(job, body, editor);
          return result.ok ? Response.json(result.value) : result.response;
        });
      },
      POST: async ({ params, request }) => {
        return handleWrite(params.token, request, async (job) => {
          if (job.status !== 'completed') {
            return notTranscribed();
          }

          let body: { template?: string };
          try {
            body = (await request.json()) as { template?: string };
          } catch {
            return apiError(400, 'invalid_body', 'Could not read the request body.');
          }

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
  if (denied) return denied;

  return run(job);
}
