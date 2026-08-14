import { createFileRoute } from '@tanstack/react-router';

import { getJobByShareToken, sharePasswordMatches } from '~/server/jobs';
import { config } from '~/server/config';
import { verifySharePassword } from '~/server/supabaseStore';
import { enforceRateLimit, shareRateLimitKey } from '~/server/rateLimit';
import { apiError, shareNotFound } from '~/server/http';

const supabaseMode = config.storage.mode === 'supabase';

export const Route = createFileRoute('/api/share/$token/verify')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const limited = enforceRateLimit(
          request,
          shareRateLimitKey(params.token, request),
          config.rateLimit.shareVerify,
        );
        if (limited) return limited;

        const job = await getJobByShareToken(params.token);
        if (!job) {
          return shareNotFound();
        }

        let password = '';
        try {
          const body = (await request.json()) as { password?: string };
          password = body?.password ?? '';
        } catch {
          // treat as empty
        }

        const locked = supabaseMode
          ? Boolean(job.shareRequiresPassword)
          : job.sharePasswordHash !== null;
        if (!locked) {
          return Response.json({ ok: true });
        }

        const ok = supabaseMode
          ? await verifySharePassword(params.token, password)
          : sharePasswordMatches(job.sharePasswordHash!, password);
        if (!ok) {
          return apiError(403, 'share_password_invalid', 'That password is incorrect.');
        }
        return Response.json({ ok: true });
      },
    },
  },
});
