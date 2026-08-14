import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getJobForUser } from '~/server/jobs';
import { structuredMinutesForJob } from '~/server/jobActions';
import { config } from '~/server/config';
import { enforceRateLimit, userRateLimitKey } from '~/server/rateLimit';

export const Route = createFileRoute('/api/jobs/$jobId/structured-minutes')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const limited = enforceRateLimit(
          request,
          userRateLimitKey(auth.id, request),
          config.rateLimit.structuredMinutes,
        );
        if (limited) return limited;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) {
          return Response.json(
            {
              error: {
                code: 'not_found',
                message: 'This job no longer exists. It may have expired or been removed.',
              },
            },
            { status: 404 },
          );
        }

        let regenerate = false;
        try {
          const body = (await request.json()) as { regenerate?: boolean };
          regenerate = body?.regenerate === true;
        } catch {
          // Empty body means "give me the stored result if there is one".
        }

        const result = await structuredMinutesForJob(job, regenerate);
        return result.ok ? Response.json(result.value) : result.response;
      },
    },
  },
});
