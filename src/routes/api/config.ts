import { createFileRoute } from '@tanstack/react-router'

import { config } from '~/server/config'

export const Route = createFileRoute('/api/config')({
  server: {
    handlers: {
      GET: async () =>
        Response.json({
          audioEnhance: config.enhancement.enabled,
        }),
    },
  },
})