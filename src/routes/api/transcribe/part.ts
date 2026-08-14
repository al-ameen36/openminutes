import { createFileRoute } from '@tanstack/react-router';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { ALLOWED_AUDIO_EXTENSIONS, SUPPORTED_AUDIO_LABEL } from '~/shared/types';
import { authenticate } from '~/server/auth';
import { config } from '~/server/config';
import { enforceRateLimit, userRateLimitKey } from '~/server/rateLimit';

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
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const limited = enforceRateLimit(
          request,
          userRateLimitKey(auth.id, request),
          config.rateLimit.upload,
        );
        if (limited) return limited;

        const uploadId = request.headers.get('x-openminutes-upload-id');
        const filename = request.headers.get('x-openminutes-filename');
        if (!uploadId || !filename) {
          return jsonError(400, 'missing_metadata', 'Missing upload id or filename.');
        }
        const ext = extensionOf(filename);
        if (!isAllowed(ext)) {
          return jsonError(
            415,
            'unsupported_type',
            `"${filename}" is not a supported audio format. Supported: ${SUPPORTED_AUDIO_LABEL}.`,
          );
        }

        const declaredSize = request.headers.get('content-length');
        const size = declaredSize == null ? null : Number(declaredSize);
        if (size === 0) {
          return jsonError(400, 'empty_file', 'The audio file is empty.');
        }
        if (size != null && Number.isFinite(size) && size > config.uploads.maxBytes) {
          return jsonError(
            413,
            'file_too_large',
            `Audio files must be smaller than ${formatBytes(config.uploads.maxBytes)}.`,
          );
        }

        const partId = randomUUID();
        const dir = join(config.storage.dir, 'staging', uploadId);
        await mkdir(dir, { recursive: true });
        const filePath = join(dir, `${partId}${ext}`);

        if (!request.body) {
          return jsonError(400, 'empty_file', 'The audio file is empty.');
        }
        try {
          await pipeline(Readable.fromWeb(request.body as never), createWriteStream(filePath));
        } catch (err) {
          console.error(`[transcribe/part] failed to write upload ${partId}`, err);
          return jsonError(500, 'write_failed', 'Could not save the upload.');
        }

        return Response.json({ partId });
      },
    },
  },
});

function extensionOf(name: string): string {
  return extname(name).toLowerCase();
}

function isAllowed(ext: string): boolean {
  return (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(0)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function jsonError(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}
