import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { deleteJob, getJobForUser, toPublicJob } from '~/server/jobs';
import { generateTemplateMinutes, patchJob, type PatchBody } from '~/server/jobActions';
import { apiError, notFound, notTranscribed, readJson } from '~/server/http';

export const Route = createFileRoute('/api/jobs/$jobId')({
  server: {
    handlers: {
      DELETE: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) return notFound();
        const deleted = await deleteJob(job.id);
        if (!deleted) return notFound();
        return Response.json({ ok: true });
      },
      POST: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) {
          return notFound();
        }
        if (job.status !== 'completed' || !job.transcript) {
          return notTranscribed();
        }

        const body = await readJson<{ template?: string }>(request);
        if (!body) return apiError(400, 'invalid_body', 'Could not read the request body.');

        const result = await generateTemplateMinutes(job, body.template ?? 'formal');
        return result.ok ? Response.json(result.value) : result.response;
      },
      GET: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) {
          return notFound();
        }
        return Response.json(toPublicJob(job));
      },
      PATCH: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) {
          return notFound();
        }

        const body = await readJson<PatchBody>(request);
        if (!body) return apiError(400, 'invalid_body', 'Could not read the request body.');

        const result = patchJob(job, body, auth.email);
        return result.ok ? Response.json(result.value) : result.response;
      },
    },
  },
});
