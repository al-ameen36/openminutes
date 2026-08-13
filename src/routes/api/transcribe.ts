import { createFileRoute } from '@tanstack/react-router';
import { createWriteStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { ALLOWED_AUDIO_EXTENSIONS, SUPPORTED_AUDIO_LABEL } from '~/shared/types';
import { authenticate } from '~/server/auth';
import { config } from '~/server/config';
import { createJob, markDirty, runJob } from '~/server/jobs';

export const Route = createFileRoute('/api/transcribe')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const filename = request.headers.get('x-openminutes-filename');
        if (!filename) {
          return jsonError(400, 'missing_name', 'No filename was provided.');
        }
        const ext = extensionOf(filename);
        if (!isAllowed(ext)) {
          return jsonError(
            415,
            'unsupported_type',
            `"${filename}" is not a supported audio format. Supported: ${SUPPORTED_AUDIO_LABEL}.`,
          );
        }

        // Supabase mode uploads straight to the `audio-uploads` storage bucket
        // (Vercel Functions cap request bodies at 4.5 MB, so large recordings
        // must not pass through the API); the server pulls the object down and
        // stages it locally exactly like a raw upload. Legacy/guest mode keeps
        // streaming the raw body as before.
        const storagePath = request.headers.get('x-openminutes-storage-path');
        if (storagePath && (!config.supabase.enabled || !auth.token)) {
          return jsonError(
            400,
            'storage_unavailable',
            'Storage uploads are not supported on this server.',
          );
        }
        const useStorage = storagePath !== null;

        // Reject oversized uploads from the declared size before we read a
        // byte, so a huge body is never buffered. The header name depends on
        // the source: Content-Length for raw bodies, x-openminutes-size for
        // the storage path (where the browser knows the local file size).
        const declaredSize = (() => {
          const raw = useStorage
            ? request.headers.get('x-openminutes-size')
            : request.headers.get('content-length');
          return raw == null ? null : Number(raw);
        })();
        if (declaredSize === 0) {
          return jsonError(400, 'empty_file', 'The audio file is empty.');
        }
        if (
          declaredSize != null &&
          Number.isFinite(declaredSize) &&
          declaredSize > config.uploads.maxBytes
        ) {
          return jsonError(
            413,
            'file_too_large',
            `Audio files must be smaller than ${formatBytes(config.uploads.maxBytes)}.`,
          );
        }

        const job = createJob({
          ownerId: auth.id,
          filename,
          size: declaredSize ?? 0,
          mimeType: null,
          extension: ext,
        });

        const workDir = config.storage.dir;
        await mkdir(workDir, { recursive: true });
        const filePath = join(workDir, `${job.id}${ext}`);
        let downloadedFromStorage = false;
        try {
          if (useStorage) {
            const bytes = await downloadFromStorage(storagePath!, auth.token!);
            await writeFile(filePath, bytes);
            downloadedFromStorage = true;
          } else {
            if (!request.body) {
              return jsonError(400, 'empty_file', 'The audio file is empty.');
            }
            await pipeline(Readable.fromWeb(request.body as never), createWriteStream(filePath));
          }
        } catch (err) {
          console.error(`[upload] job ${job.id}: failed to write upload`, err);
          await unlink(filePath).catch(() => {});
          return jsonError(500, 'write_failed', 'Could not save the upload.');
        }

        // The object has served its purpose once it is on disk; remove it so
        // private audio doesn't linger in the bucket.
        if (downloadedFromStorage) {
          void deleteFromStorage(storagePath!, auth.token!).catch(() => {});
        }

        job.audio.filePath = filePath;
        if (!declaredSize) {
          job.audio.size = (await stat(filePath)).size;
        }
        markDirty(job.id);

        void runJob(job.id);

        return Response.json({ jobId: job.id });
      },
    },
  },
});

/** Fetches a private audio object as the signing-in account. */
async function downloadFromStorage(path: string, token: string): Promise<Uint8Array> {
  const url = `${config.supabase.url}/storage/v1/object/audio-uploads/${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: config.supabase.publishableKey,
    },
  });
  if (!res.ok) {
    throw new Error(`storage download failed: ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

/** Removes an audio object from the bucket (best effort, owner-scoped). */
async function deleteFromStorage(path: string, token: string): Promise<void> {
  await fetch(`${config.supabase.url}/storage/v1/object/audio-uploads/${path}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: config.supabase.publishableKey,
    },
  });
}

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
