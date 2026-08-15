import { createFileRoute } from '@tanstack/react-router';

import { getJobByShareToken } from '~/server/jobs';
import { config } from '~/server/config';
import { sharedViewAccessOk } from '~/server/share';
import { enforceRateLimit, shareRateLimitKey } from '~/server/rateLimit';
import { apiError, readJson, shareNotFound } from '~/server/http';

export const Route = createFileRoute('/api/share/$token/verify')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const limited = enforceRateLimit(
          shareRateLimitKey(params.token, request),
          config.rateLimit.shareVerify,
        );
        if (limited) return limited;

        const job = await getJobByShareToken(params.token);
        if (!job) {
          return shareNotFound();
        }

        const body = await readJson<{ password?: string }>(request);
        const password = body?.password ?? '';

        // Unlocked links accept anything; verifying against a null hash would
        // otherwise reject every password.
        if (!(job.shareRequiresPassword ?? job.sharePasswordHash)) {
          return Response.json({ ok: true });
        }

        const ok = await sharedViewAccessOk(job, params.token, password);
        if (!ok) {
          return apiError(403, 'share_password_invalid', 'That password is incorrect.');
        }
        return Response.json({ ok: true });
      },
    },
  },
});
