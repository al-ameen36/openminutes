import { createFileRoute } from '@tanstack/react-router';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { authorize } from '~/server/auth';
import { config } from '~/server/config';
import { apiError, unsafeSegmentError } from '~/server/http';
import {
  audioExtension,
  audioExtensionError,
  audioSizeError,
  validateAudioContent,
} from '~/server/audioFiles';

/**
 * Stages one meeting audio part for a follow-up /api/transcribe/batch call.
 * The raw body streams straight to disk (never buffered), so large files stay
 * within memory — the guest/legacy counterpart to Supabase Storage uploads.
 * Parts are grouped under a browser-generated upload id and cleaned up when
 * the batch is created.
 */
export const Route = createFileRoute('/api/transcribe/part')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authorize(request, config.rateLimit.upload);
        if (auth instanceof Response) return auth;

        const uploadId = request.headers.get('x-openminutes-upload-id');
        const filename = request.headers.get('x-openminutes-filename');
        if (!uploadId || !filename) {
          return apiError(400, 'missing_metadata', 'Missing upload id or filename.');
        }
        const badUploadId = unsafeSegmentError(uploadId, 'upload_id');
        if (badUploadId) return badUploadId;
        const ext = audioExtension(filename);
        const unsupported = audioExtensionError(filename);
        if (unsupported) return unsupported;

        const declaredSize = request.headers.get('content-length');
        const size = declaredSize == null ? null : Number(declaredSize);
        if (size === 0) {
          return apiError(400, 'empty_file', 'The audio file is empty.');
        }
        const tooLarge = audioSizeError(size, config.uploads.maxBytes);
        if (tooLarge) return tooLarge;

        const partId = randomUUID();
        const dir = join(config.storage.dir, 'staging', uploadId);
        await mkdir(dir, { recursive: true });
        const filePath = join(dir, `${partId}${ext}`);

        if (!request.body) {
          return apiError(400, 'empty_file', 'The audio file is empty.');
        }
        try {
          await pipeline(Readable.fromWeb(request.body as never), createWriteStream(filePath));
        } catch (err) {
          console.error(`[transcribe/part] failed to write upload ${partId}`, err);
          return apiError(500, 'write_failed', 'Could not save the upload.');
        }

        const invalid = await validateAudioContent(filePath);
        if (invalid) {
          await rm(filePath, { force: true }).catch(() => {});
          return invalid;
        }

        return Response.json({ partId });
      },
    },
  },
});
