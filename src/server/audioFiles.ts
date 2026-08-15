import { extname } from 'node:path';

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
