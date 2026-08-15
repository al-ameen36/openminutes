import { createFileRoute } from '@tanstack/react-router';

import { authorize } from '~/server/auth';
import { assertCredits } from '~/server/billing';
import { getJobForUser, retryJob, toPublicJob } from '~/server/jobs';
import { config } from '~/server/config';
import { apiError, notFound } from '~/server/http';
import { userRateLimitKey } from '~/server/rateLimit';

export const Route = createFileRoute('/api/jobs/$jobId/retry')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const auth = await authorize(request, config.rateLimit.retry, (id) =>
          userRateLimitKey(id, request),
        );
        if (auth instanceof Response) return auth;

        const denied = await assertCredits(auth.id ?? '', 1);
        if (denied) return denied;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) {
          return notFound();
        }
        const started = await retryJob(job.id);
        if (!started) {
          return apiError(
            409,
            'not_retryable',
            'This job cannot be retried because the audio file is no longer available.',
          );
        }
        return Response.json(toPublicJob(job));
      },
    },
  },
});
