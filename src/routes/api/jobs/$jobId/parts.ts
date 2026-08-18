import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getJobForUser, reorderJobParts, toPublicJob } from '~/server/jobs';
import { apiError, notFound, readJson } from '~/server/http';

/**
 * Rearranges a completed meeting's recordings into a new order. Parts are
 * re-laid back-to-back and the transcript is re-keyed into the new time
 * ranges, so no re-transcription is needed.
 */
export const Route = createFileRoute('/api/jobs/$jobId/parts')({
  server: {
    handlers: {
      PATCH: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) return notFound();

        if (job.status !== 'completed') {
          return apiError(
            409,
            'not_completed',
            'Finish the transcription before re-arranging the recordings.',
          );
        }

        const body = await readJson<{ orderedIds?: unknown }>(request);
        const orderedIds = body?.orderedIds;
        if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
          return apiError(400, 'invalid_order', 'A non-empty list of recording ids is required.');
        }

        const updated = reorderJobParts(job.id, orderedIds as string[]);
        if (!updated) {
          return apiError(
            400,
            'invalid_order',
            'The new order must include every recording exactly once.',
          );
        }

        return Response.json(toPublicJob(updated));
      },
    },
  },
});
