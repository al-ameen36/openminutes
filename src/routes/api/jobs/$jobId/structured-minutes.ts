import { createFileRoute } from '@tanstack/react-router';

import { authorize } from '~/server/auth';
import { getJobForUser } from '~/server/jobs';
import { structuredMinutesForJob } from '~/server/jobActions';
import { config } from '~/server/config';
import { notFound, readRegenerateFlag } from '~/server/http';
import { userRateLimitKey } from '~/server/rateLimit';

export const Route = createFileRoute('/api/jobs/$jobId/structured-minutes')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const auth = await authorize(request, config.rateLimit.structuredMinutes, (id) =>
          userRateLimitKey(id, request),
        );
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) {
          return notFound();
        }

        const regenerate = await readRegenerateFlag(request);

        const result = await structuredMinutesForJob(job, regenerate);
        return result.ok ? Response.json(result.value) : result.response;
      },
    },
  },
});
