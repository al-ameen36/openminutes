import { open } from 'node:fs/promises';
import { extname } from 'node:path';

import { fileTypeFromBuffer } from 'file-type';

import { ALLOWED_AUDIO_EXTENSIONS, SUPPORTED_AUDIO_LABEL } from '~/shared/types';
import { formatBytes } from '~/shared/format';
import { apiError } from './http';

/** The lowercased extension of a filename, including the leading dot. */
export function audioExtension(name: string): string {
  return extname(name).toLowerCase();
}

/** Whether an extension (with leading dot) is one the server accepts. */
export function isAllowedAudioExtension(ext: string): boolean {
  return (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}

/** A 415 Response when the filename's extension isn't a supported format. */
export function audioExtensionError(filename: string): Response | null {
  if (isAllowedAudioExtension(audioExtension(filename))) return null;
  return apiError(
    415,
    'unsupported_type',
    `"${filename}" is not a supported audio format. Supported: ${SUPPORTED_AUDIO_LABEL}.`,
  );
}

/** A 413 Response when a declared size exceeds the upload limit. */
export function audioSizeError(size: number | null | undefined, maxBytes: number): Response | null {
  if (size == null || !Number.isFinite(size) || size <= maxBytes) return null;
  return apiError(
    413,
    'file_too_large',
    `Audio files must be smaller than ${formatBytes(maxBytes)}.`,
  );
}

/**
 * The magic-byte check for a staged upload. The extension allowlist above only
 * proves the filename, so this inspects the actual bytes: the file must be
 * identifiable as an audio container (or the MP4 container some phones record
 * meetings in) regardless of what the client called it. Anything else — an
 * executable renamed to .wav, an HTML file, an archive — is rejected.
 *
 * Reads just the leading sample (4100 bytes), not the whole file. Detection
 * runs on that buffer because file-type's `fromFile` lazily dynamic-imports
 * `strtok3` at call time, which the production build (server output ships
 * without node_modules) cannot resolve — this path keeps detection on the
 * bundled buffer tokenizer.
 */
export async function validateAudioContent(filePath: string): Promise<Response | null> {
  let detected;
  try {
    const handle = await open(filePath, 'r');
    try {
      const sample = Buffer.alloc(4100);
      const { bytesRead } = await handle.read(sample, 0, sample.length, 0);
      detected = await fileTypeFromBuffer(sample.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch (err) {
    console.error('[audioFiles] content detection failed:', err);
    return apiError(500, 'scan_failed', 'Could not verify the audio file. Please try again.');
  }
  if (detected && (detected.mime.startsWith('audio/') || detected.mime === 'video/mp4')) {
    return null;
  }
  return apiError(
    415,
    'unsupported_content',
    'The file does not look like an audio recording. Please upload a supported audio format.',
  );
}
