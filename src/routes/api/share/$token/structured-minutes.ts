import { createFileRoute } from '@tanstack/react-router';

import { getJobByShareToken } from '~/server/jobs';
import { runStructuredMinutes } from '~/server/jobActions';
import { requireShareWrite } from '~/server/share';
import { tryAuthenticate } from '~/server/auth';
import { getShareOwner } from '~/server/billing';
import { config, supabaseMode } from '~/server/config';
import { enforceRateLimit, shareRateLimitKey } from '~/server/rateLimit';
import { apiError, notTranscribed, readRegenerateFlag, shareNotFound } from '~/server/http';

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

        const regenerate = await readRegenerateFlag(request);

        // Supabase mode: minutes are read-only on the share surface now.
        // Any signed-in viewer may read persisted minutes, but fresh runs
        // consume the owner's LLM budget and belong to the owner's workspace.
        if (supabaseMode) {
          const viewer = await tryAuthenticate(request);
          if (!viewer) {
            return apiError(401, 'auth_required', 'Sign in to view this shared workspace.');
          }
          if (regenerate) {
            return apiError(
              403,
              'owner_only',
              'Generating new minutes is available to the workspace owner.',
            );
          }
          if (job.status !== 'completed') {
            return notTranscribed();
          }
          if (!job.structuredMinutes) {
            return apiError(
              404,
              'minutes_missing',
              'No minutes have been generated for this workspace yet.',
            );
          }
          return Response.json(job.structuredMinutes);
        }

        const denied = await requireShareWrite(request, job, params.token);
        if (denied instanceof Response) return denied;

        // Read-only viewers may read persisted minutes, but generating fresh
        // ones consumes the LLM, so that write is gated by the password above.
        if (!regenerate && job.structuredMinutes) {
          return Response.json(job.structuredMinutes);
        }

        // Fresh AI runs are billed to the workspace owner, not the visitor.
        let payer: string | null = null;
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

        return runStructuredMinutes({ job, regenerate, payerId: payer ?? '' });
      },
    },
  },
});
