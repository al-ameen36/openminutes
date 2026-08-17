import { createFileRoute } from '@tanstack/react-router';

import { config } from '~/server/config';
import { checkStorageReachable } from '~/server/supabaseStore';

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        if (config.supabase.enabled) {
          const error = await checkStorageReachable();
          if (error) {
            return Response.json({ status: 'degraded', error }, { status: 503 });
          }
        }
        return Response.json({ status: 'ok' });
      },
    },
  },
});
