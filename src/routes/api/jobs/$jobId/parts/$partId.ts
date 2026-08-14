import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getJobForUser, removeJobPart, retimeJobPart, runJob, toPublicJob } from '~/server/jobs';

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
          return Response.json(
            {
              error: {
                code: 'not_completed',
                message: 'Wait for the current transcription to finish before removing recordings.',
              },
            },
            { status: 409 },
          );
        }

        const updated = removeJobPart(job.id, params.partId);
        if (!updated) {
          return Response.json(
            {
              error: {
                code: 'cannot_remove',
                message:
                  'This recording cannot be removed. A meeting needs at least one audio part.',
              },
            },
            { status: 400 },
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
          return Response.json(
            {
              error: {
                code: 'not_completed',
                message: 'Finish the transcription before re-arranging the recordings.',
              },
            },
            { status: 409 },
          );
        }

        let body: { startOffsetMs?: number };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json(
            { error: { code: 'invalid_body', message: 'Could not read the request body.' } },
            { status: 400 },
          );
        }

        const { startOffsetMs } = body;
        if (
          typeof startOffsetMs !== 'number' ||
          !Number.isFinite(startOffsetMs) ||
          startOffsetMs < 0
        ) {
          return Response.json(
            {
              error: {
                code: 'invalid_offset',
                message: 'The start time must be a positive value.',
              },
            },
            { status: 400 },
          );
        }

        const updated = retimeJobPart(job.id, params.partId, startOffsetMs);
        if (!updated) {
          return Response.json(
            {
              error: {
                code: 'overlapping_parts',
                message: 'A recording can\u2019t start before the previous one ends.',
              },
            },
            { status: 400 },
          );
        }

        return Response.json(toPublicJob(updated));
      },
    },
  },
});

function notFound() {
  return Response.json(
    {
      error: {
        code: 'not_found',
        message: 'This workspace no longer exists. It may have expired or been removed.',
      },
    },
    { status: 404 },
  );
}
