import { createFileRoute } from '@tanstack/react-router';

import type { MeetingMinutes } from '~/shared/types';
import { getJobByShareToken } from '~/server/jobs';
import { structuredMinutesForJob } from '~/server/jobActions';
import { requireShareWrite } from '~/server/share';
import { config } from '~/server/config';
import { writeSharedJob } from '~/server/supabaseStore';
import { enforceRateLimit, shareRateLimitKey } from '~/server/rateLimit';

const supabaseMode = config.storage.mode === 'supabase';

export const Route = createFileRoute('/api/share/$token/structured-minutes')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const limited = enforceRateLimit(
          request,
          shareRateLimitKey(params.token, request),
          config.rateLimit.shareStructuredMinutes,
        );
        if (limited) return limited;

        const job = await getJobByShareToken(params.token);
        if (!job) {
          return Response.json(
            {
              error: {
                code: 'share_not_found',
                message:
                  'This share link is invalid or sharing has been turned off for this workspace.',
              },
            },
            { status: 404 },
          );
        }

        const denied = await requireShareWrite(request, job, params.token);
        if (denied) return denied;

        let regenerate = false;
        try {
          const body = (await request.json()) as { regenerate?: boolean };
          regenerate = body?.regenerate === true;
        } catch {
          // Empty body means "give me the stored result if there is one".
        }

        // Read-only viewers may read persisted minutes, but generating fresh
        // ones consumes the LLM, so that write is gated by the password above.
        if (!regenerate && job.structuredMinutes) {
          return Response.json(job.structuredMinutes);
        }

        // Supabase mode: the new minutes are persisted through the SQL share
        // write (the row isn't the caller's own account).
        const persist = supabaseMode
          ? async (minutes: MeetingMinutes) => {
              await writeSharedJob(params.token, request.headers.get('x-share-password'), {
                structuredMinutes: minutes,
                structuredMinutesStale: false,
              });
            }
          : undefined;

        const result = await structuredMinutesForJob(job, regenerate, persist);
        return result.ok ? Response.json(result.value) : result.response;
      },
    },
  },
});
