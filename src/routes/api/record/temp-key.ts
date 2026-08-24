import { createFileRoute } from '@tanstack/react-router';
import { config } from '~/server/config';
import { TempKeyError, mintTempKey } from '~/server/transcription/tempKeys';

export const Route = createFileRoute('/api/record/temp-key')({
  server: {
    handlers: {
      POST: async () => {
        if (!config.speechmatics.apiKey) {
          return Response.json(
            {
              error: { code: 'unavailable', message: 'Real-time transcription is not configured.' },
            },
            { status: 503 },
          );
        }

        try {
          const tempKey = await mintTempKey();
          return Response.json({
            tempKey,
            endpoint: config.speechmatics.rtEndpoint,
            ttlSec: config.speechmatics.rtTempKeyTtlSec,
          });
        } catch (err) {
          console.error('[record] Temp key generation failed:', err);
          if (err instanceof TempKeyError) {
            return Response.json(
              { error: { code: err.code, message: err.message } },
              { status: err.httpStatus },
            );
          }
          return Response.json(
            {
              error: { code: 'server_error', message: 'Could not create a transcription session.' },
            },
            { status: 500 },
          );
        }
      },
    },
  },
});
