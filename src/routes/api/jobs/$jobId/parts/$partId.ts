import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getJobForUser, removeJobPart, retimeJobPart, runJob, toPublicJob } from '~/server/jobs';
import { apiError, notFound } from '~/server/http';

/**
 * Removes one audio part from a completed meeting and re-transcribes the
 * remaining parts so the timeline stays consistent. The last remaining part
 * can't be removed — delete the whole workspace instead.
 */
export const Route = createFileRoute('/api/jobs/$jobId/parts/$partId')({
  server: {
    handlers: {
      DELETE: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) return notFound();

        if (job.status !== 'completed') {
          return apiError(
            409,
            'not_completed',
            'Wait for the current transcription to finish before removing recordings.',
          );
        }

        const updated = removeJobPart(job.id, params.partId);
        if (!updated) {
          return apiError(
            400,
            'cannot_remove',
            'This recording cannot be removed. A meeting needs at least one audio part.',
          );
        }

        void runJob(updated.id);
        return Response.json(toPublicJob(updated));
      },

      /**
       * Moves a part to a new start time; every part after it shifts along by
       * the same amount. The transcript is re-keyed into the new ranges, so
       * the workspace stays correct without a re-transcription.
       */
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

        let body: { startOffsetMs?: number };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return apiError(400, 'invalid_body', 'Could not read the request body.');
        }

        const { startOffsetMs } = body;
        if (
          typeof startOffsetMs !== 'number' ||
          !Number.isFinite(startOffsetMs) ||
          startOffsetMs < 0
        ) {
          return apiError(400, 'invalid_offset', 'The start time must be a positive value.');
        }

        const updated = retimeJobPart(job.id, params.partId, startOffsetMs);
        if (!updated) {
          return apiError(
            400,
            'overlapping_parts',
            'A recording can\u2019t start before the previous one ends.',
          );
        }

        return Response.json(toPublicJob(updated));
      },
    },
  },
});
