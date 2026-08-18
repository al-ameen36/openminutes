import { createFileRoute } from '@tanstack/react-router';

import { authenticate } from '~/server/auth';
import { getBilling } from '~/server/billing';

export const Route = createFileRoute('/api/billing')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const refreshFx = new URL(request.url).searchParams.get('refreshFx') === '1';
        return Response.json(await getBilling(auth.id ?? '', { refreshFx }));
      },
    },
  },
});
