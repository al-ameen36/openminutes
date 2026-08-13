import { createFileRoute } from '@tanstack/react-router';

import type { Transcript } from '~/shared/types';
import { authenticate } from '~/server/auth';
import { deleteJob, getJobForUser, toPublicJob } from '~/server/jobs';
import { generateTemplateMinutes, patchJob } from '~/server/jobActions';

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
          return Response.json(
            {
              error: {
                code: 'not_transcribed',
                message: 'This job has not finished transcribing yet.',
              },
            },
            { status: 409 },
          );
        }

        let body: { template?: string };
        try {
          body = (await request.json()) as { template?: string };
        } catch {
          return Response.json(
            {
              error: {
                code: 'invalid_body',
                message: 'Could not read the request body.',
              },
            },
            { status: 400 },
          );
        }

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
          return Response.json(
            {
              error: {
                code: 'invalid_body',
                message: 'Could not read the request body.',
              },
            },
            { status: 400 },
          );
        }

        const result = patchJob(job, body, auth.email);
        return result.ok ? Response.json(result.value) : result.response;
      },
    },
  },
});

function notFound() {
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
