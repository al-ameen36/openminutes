import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getJobForUser, setShareConfig } from '~/server/jobs';
import { upsertOwnedJob } from '~/server/supabaseStore';
import { config } from '~/server/config';
import { apiError, notFound } from '~/server/http';

export const Route = createFileRoute('/api/jobs/$jobId/share')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) return notFound();

        let body: { enabled?: boolean; password?: string | null };
        try {
          body = (await request.json()) as {
            enabled?: boolean;
            password?: string | null;
          };
        } catch {
          return apiError(400, 'invalid_body', 'Could not read the request body.');
        }

        const enabled = body.enabled === true;
        let password: string | null = null;
        if (body.password != null) {
          if (typeof body.password !== 'string') {
            return apiError(400, 'invalid_body', 'Share password must be a string.');
          }
          const trimmed = body.password.trim();
          if (!trimmed) {
            return apiError(400, 'invalid_body', 'Share password must not be empty.');
          }
          if (trimmed.length > 200) {
            return apiError(400, 'invalid_body', 'Share password must be 200 characters or fewer.');
          }
          password = trimmed;
        }

        const result = setShareConfig(job.id, { enabled, password });
        if (!result) return notFound();

        // Persist durably before acknowledging: a share password must be live
        // in the database the moment the owner moves on, not left to a
        // debounced flush that another instance's stale copy could overwrite.
        if (config.storage.mode === 'supabase' && job.ownerId) {
          const saved = await upsertOwnedJob(result.job);
          if (!saved) {
            return apiError(
              500,
              'share_save_failed',
              'Sharing settings could not be saved. Please try again.',
            );
          }
        }

        return Response.json({
          shareToken: result.shareToken,
          shareEnabled: result.shareToken !== null,
          shareRequiresPassword: job.sharePasswordHash != null,
        });
      },
    },
  },
});
