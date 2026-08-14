import { extname } from 'node:path';

import { ALLOWED_AUDIO_EXTENSIONS } from '~/shared/types';

/** The lowercased extension of a filename, including the leading dot. */
export function audioExtension(name: string): string {
  return extname(name).toLowerCase();
}

/** Whether an extension (with leading dot) is one the server accepts. */
export function isAllowedAudioExtension(ext: string): boolean {
  return (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}
