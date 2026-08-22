import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getJobForUser } from '~/server/jobs';
import { saveShareEditors } from '~/server/supabaseStore';
import { supabaseMode } from '~/server/config';
import { apiError, notFound, readJson } from '~/server/http';

const EDITOR_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EDITORS = 50;
const MAX_EMAIL_LENGTH = 320;

export const Route = createFileRoute('/api/jobs/$jobId/share/editors')({
  server: {
    handlers: {
      PUT: async ({ params, request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        // Edit lists only exist where accounts do; local-mode links keep
        // their open editing model.
        if (!supabaseMode) {
          return apiError(400, 'unavailable', 'Edit lists need account mode.');
        }

        const ownerId = auth.id;
        if (!ownerId) {
          return apiError(401, 'auth_required', 'Sign in to manage editors.');
        }

        const job = await getJobForUser(params.jobId, auth.id);
        if (!job) return notFound();

        const body = await readJson<{ editors?: unknown }>(request);
        if (!body || !Array.isArray(body.editors)) {
          return apiError(400, 'invalid_body', 'editors must be an array of addresses.');
        }

        const seen = new Set<string>();
        for (const raw of body.editors) {
          if (typeof raw !== 'string') {
            return apiError(400, 'invalid_email', 'Every editor must be an email address.');
          }
          const email = raw.trim().toLowerCase();
          if (!EDITOR_EMAIL_PATTERN.test(email) || email.length > MAX_EMAIL_LENGTH) {
            return apiError(400, 'invalid_email', `"${raw}" is not a valid email address.`);
          }
          seen.add(email);
        }
        if (seen.size > MAX_EDITORS) {
          return apiError(
            400,
            'too_many_editors',
            `A workspace can have at most ${MAX_EDITORS} editors.`,
          );
        }

        // Whole-list replace: the modal always sends the full final list.
        const editors = [...seen];
        const saved = await saveShareEditors(job.id, ownerId, editors);
        if (!saved) {
          return apiError(
            500,
            'editors_save_failed',
            'The edit list could not be saved. Please try again.',
          );
        }

        // Keep the in-memory copy in sync so later debounced flushes don't
        // clobber the RPC-written rows with a stale snapshot.
        job.editors = editors;

        return Response.json({ editors });
      },
    },
  },
});
