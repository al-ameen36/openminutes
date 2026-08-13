import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { config } from '~/server/config';

export class AudioConvertError extends Error {
  /** True when the ffmpeg binary itself was missing (vs. it failing to decode). */
  readonly notFound: boolean;
  constructor(message: string, notFound = false) {
    super(message);
    this.name = 'AudioConvertError';
    this.notFound = notFound;
  }
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk));
    child.on('error', (err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        reject(new AudioConvertError(`${cmd} was not found.`, true));
      } else {
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (code === 0) resolve();
      else
        reject(
          new AudioConvertError(
            `${cmd} exited with code ${code}${stderr ? `: ${stderr.trim()}` : ''}`,
            false,
          ),
        );
    });
  });
}

export async function toSpeechWav(inputPath: string): Promise<string> {
  const workDir = config.storage.dir;
  await mkdir(workDir, { recursive: true });

  const outPath = join(workDir, `${randomUUID()}-16k.wav`);
  await run(config.audio.ffmpeg, [
    '-y',
    '-i',
    inputPath,
    '-ar',
    '16000',
    '-ac',
    '1',
    '-sample_fmt',
    's16',
    outPath,
  ]);
  return outPath;
}
