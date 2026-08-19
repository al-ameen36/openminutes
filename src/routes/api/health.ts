import { createFileRoute } from '@tanstack/react-router';

import { config } from '~/server/config';
import { checkLocalStorageReachable } from '~/server/store';
import { checkStorageReachable } from '~/server/supabaseStore';

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        // The probe is the durable store for the mode: the jobs table in
        // Supabase mode, the local data dir in legacy mode.
        const error = config.supabase.enabled
          ? await checkStorageReachable()
          : await checkLocalStorageReachable();
        if (error) {
          return Response.json({ status: 'degraded', error }, { status: 503 });
        }
        return Response.json({ status: 'ok' });
      },
    },
  },
});
