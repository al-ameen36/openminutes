import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { listJobs } from '~/server/jobs';

export const Route = createFileRoute('/api/jobs/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        return Response.json({ jobs: await listJobs(auth.id) });
      },
    },
  },
});
