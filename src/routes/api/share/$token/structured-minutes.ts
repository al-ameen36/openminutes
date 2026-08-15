import { createFileRoute } from '@tanstack/react-router';

import type { MeetingMinutes } from '~/shared/types';
import { getJobByShareToken } from '~/server/jobs';
import { runStructuredMinutes } from '~/server/jobActions';
import { requireShareWrite } from '~/server/share';
import { getShareOwner } from '~/server/billing';
import { config, supabaseMode } from '~/server/config';
import { writeSharedJob } from '~/server/supabaseStore';
import { enforceRateLimit, shareRateLimitKey } from '~/server/rateLimit';
import { apiError, readRegenerateFlag, shareNotFound } from '~/server/http';

export const Route = createFileRoute('/api/share/$token/structured-minutes')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const limited = enforceRateLimit(
          shareRateLimitKey(params.token, request),
          config.rateLimit.shareStructuredMinutes,
        );
        if (limited) return limited;

        const job = await getJobByShareToken(params.token);
        if (!job) {
          return shareNotFound();
        }

        const denied = await requireShareWrite(request, job, params.token);
        if (denied instanceof Response) return denied;

        const regenerate = await readRegenerateFlag(request);

        // Read-only viewers may read persisted minutes, but generating fresh
        // ones consumes the LLM, so that write is gated by the password above.
        if (!regenerate && job.structuredMinutes) {
          return Response.json(job.structuredMinutes);
        }

        // Fresh AI runs are billed to the workspace owner, not the visitor.
        let payer = null;
        if (config.flutterwave.enabled) {
          payer = await getShareOwner(params.token);
          if (!payer) {
            return apiError(
              500,
              'share_owner_missing',
              'Could not resolve the account that owns this workspace.',
            );
          }
        }

        // Supabase mode: the new minutes are persisted through the SQL share
        // write (the row isn't the caller's own account). A failed write must
        // surface so the run is refunded instead of charging the owner.
        const persist = supabaseMode
          ? async (minutes: MeetingMinutes) => {
              const saved = await writeSharedJob(
                params.token,
                request.headers.get('x-share-password'),
                {
                  structuredMinutes: minutes,
                  structuredMinutesStale: false,
                },
              );
              if (!saved) {
                throw new Error('Could not save the generated minutes.');
              }
            }
          : undefined;

        return runStructuredMinutes({ job, regenerate, payerId: payer ?? '', persist });
      },
    },
  },
});
