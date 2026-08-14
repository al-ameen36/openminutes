import { createFileRoute } from '@tanstack/react-router';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { ALLOWED_AUDIO_EXTENSIONS, SUPPORTED_AUDIO_LABEL } from '~/shared/types';
import { authenticate } from '~/server/auth';
import { config } from '~/server/config';
import { appendJobParts, createJob, getJobForUser, runJob } from '~/server/jobs';
import { downloadAudioObject } from '~/server/supabaseStore';
import { enforceRateLimit, userRateLimitKey } from '~/server/rateLimit';
import type { StoredPart } from '~/server/audioParts';

const MAX_PARTS = 12;

/**
 * Creates a meeting from one or more staged audio parts, or appends them to an
 * existing completed meeting. Parts are referenced either by a Supabase
 * Storage path (signed-in mode) or by the `partId` returned from the staging
 * endpoint keyed under the client's `uploadId` (legacy/guest mode). The client
 * never says where a part sits on the timeline — the server measures each
 * recording and stacks them one after another during transcription.
 */
export const Route = createFileRoute('/api/transcribe/batch')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticate(request);
        if (auth instanceof Response) return auth;

        const limited = enforceRateLimit(
          request,
          userRateLimitKey(auth.id, request),
          config.rateLimit.transcribe,
        );
        if (limited) return limited;

        let body: {
          uploadId?: string;
          jobId?: string;
          parts?: {
            storagePath?: string;
            partId?: string;
            filename?: string;
            size?: number;
          }[];
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return jsonError(400, 'invalid_body', 'Could not read the request body.');
        }

        const rawParts = Array.isArray(body.parts) ? body.parts : [];
        if (rawParts.length === 0 || rawParts.length > MAX_PARTS) {
          return jsonError(
            400,
            'invalid_parts',
            `A meeting needs between 1 and ${MAX_PARTS} audio parts.`,
          );
        }
        const uploadId = body.uploadId;
        if (!uploadId) {
          return jsonError(400, 'missing_upload', 'The upload id is required.');
        }

        try {
          // Validate the manifest up front so nothing is staged for a bad
          // batch. Offsets are not accepted from the client — the server
          // measures each recording and stacks them one after another when it
          // transcribes. The meeting's position is adjusted later, in the
          // workspace, after the user can see the timeline.
          if (body.jobId) {
            await ensureAppendable(body.jobId, auth.id);
          }
          for (const part of rawParts) {
            const filename = part.filename ?? '';
            if (!isAllowed(extensionOf(filename))) {
              return jsonError(
                415,
                'unsupported_type',
                `"${filename}" is not a supported audio format. Supported: ${SUPPORTED_AUDIO_LABEL}.`,
              );
            }
            if (
              part.size != null &&
              Number.isFinite(part.size) &&
              part.size > config.uploads.maxBytes
            ) {
              return jsonError(
                413,
                'file_too_large',
                `Audio files must be smaller than ${formatBytes(config.uploads.maxBytes)}.`,
              );
            }
          }

          const jobId = body.jobId ?? randomUUID();
          const audioDir = join(config.storage.dir, 'audio', jobId);
          await mkdir(audioDir, { recursive: true });
          const stagedDir = join(config.storage.dir, 'staging', uploadId);

          // Resolve and retain each part: bucket download (signed-in mode) or
          // the staged upload (legacy mode), moved under audio/<jobId>/.
          const parts: StoredPart[] = [];
          for (const spec of rawParts) {
            const partId = spec.partId ?? randomUUID();
            const ext = extensionOf(spec.filename ?? '');
            const targetPath = join(audioDir, `${partId}${ext}`);

            if (spec.storagePath) {
              if (!config.supabase.enabled || !auth.token) {
                return jsonError(
                  400,
                  'storage_unavailable',
                  'Storage uploads are not supported on this server.',
                );
              }
              const bytes = await downloadAudioObject(auth.id, spec.storagePath);
              await writeFile(targetPath, bytes);
              parts.push({
                id: partId,
                filename: spec.filename ?? '',
                size: spec.size ?? bytes.length,
                mimeType: null,
                durationMs: null,
                startOffsetMs: 0,
                autoOffset: true,
                filePath: targetPath,
                storagePath: spec.storagePath,
              });
            } else if (spec.partId) {
              const stagedPath = join(stagedDir, `${spec.partId}${ext}`);
              await stat(stagedPath);
              await rename(stagedPath, targetPath);
              parts.push({
                id: spec.partId,
                filename: spec.filename ?? '',
                size: spec.size ?? 0,
                mimeType: null,
                durationMs: null,
                startOffsetMs: 0,
                autoOffset: true,
                filePath: targetPath,
              });
            } else {
              return jsonError(
                400,
                'missing_source',
                'Each part needs a storage path or staged upload.',
              );
            }
          }

          const job = body.jobId
            ? appendJobParts(body.jobId, parts)
            : createJob({ ownerId: auth.id, id: jobId, parts });
          if (!job) {
            return jsonError(
              409,
              'not_completed',
              'This workspace cannot accept new recordings right now.',
            );
          }

          void runJob(job.id);
          return Response.json({ jobId: job.id });
        } catch (err) {
          if (err instanceof BatchError) {
            return jsonError(err.status, err.code, err.message);
          }
          throw err;
        } finally {
          // Parts have been moved to audio/<jobId>/ (retained) by this point,
          // so the staging directory holds nothing we still need.
          if (uploadId) {
            await rm(join(config.storage.dir, 'staging', uploadId), {
              recursive: true,
              force: true,
            }).catch(() => {});
          }
        }
      },
    },
  },
});

/**
 * Ensures an existing meeting can accept appended parts (exists and finished
 * transcribing). Returns nothing — new parts always stack after the last one.
 */
async function ensureAppendable(jobId: string, ownerId: string | null): Promise<void> {
  const existing = await getJobForUser(jobId, ownerId);
  if (!existing) {
    throw new BatchError(404, 'not_found', 'This workspace no longer exists.');
  }
  if (existing.status !== 'completed') {
    throw new BatchError(
      409,
      'not_completed',
      'Wait for the current transcription to finish before adding more recordings.',
    );
  }
}

class BatchError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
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
