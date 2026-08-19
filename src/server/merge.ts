import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AudioConvertError, SAMPLE_RATE } from './convert';

const execFileAsync = promisify(execFile);

const require = createRequire(import.meta.url);

/**
 * The server bundles a static ffmpeg binary so parts can be concatenated into
 * a single recording before transcription — this is what makes speaker labels
 * consistent across a multi-part meeting. ffmpeg-static's own entry point is
 * deliberately not imported: the Nitro build wraps it as ESM, where `__dirname`
 * is undefined and evaluating the module throws on every request. Resolve the
 * binary ourselves instead — FFMPEG_BIN override, a copy bundled next to the
 * built server, then the installed package.
 */
function resolveFfmpegBinary(): string | null {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  if (process.env.FFMPEG_BIN && existsSync(process.env.FFMPEG_BIN)) {
    return process.env.FFMPEG_BIN;
  }
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 3; depth += 1) {
    const candidate = join(dir, 'ffmpeg-static', exe);
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  try {
    const pkgDir = dirname(require.resolve('ffmpeg-static/package.json'));
    const candidate = join(pkgDir, exe);
    if (existsSync(candidate)) return candidate;
  } catch {
    // package not installed — treated as "ffmpeg unavailable" below
  }
  return null;
}

const ffmpegPath = resolveFfmpegBinary();
const ffmpegAvailable = ffmpegPath !== null;

type FfmpegError = Error & { stderr?: string };

/** Runs ffmpeg, capturing stderr so failures can carry the real cause. */
async function runFfmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  if (!ffmpegAvailable) {
    throw new AudioConvertError(
      'The audio processor is not available on this server. Please try again later.',
    );
  }
  try {
    const { stdout, stderr } = await execFileAsync(ffmpegPath as string, args, {
      maxBuffer: 16 * 1024 * 1024,
    });
    return { stdout, stderr };
  } catch (err) {
    const error = err as FfmpegError;
    throw new AudioConvertError(
      `The audio processor could not read one of the recordings. ${
        error.stderr?.split('\n').filter(Boolean).at(-1) ?? ''
      }`.trim(),
    );
  }
}

/** Concatenates all recordings into a single 16 kHz mono WAV file. */
export async function mergeParts(parts: { filePath: string }[], outputPath: string): Promise<void> {
  const inputs = parts.map((part) => ['-i', part.filePath]).flat();
  // Concat requires identical stream parameters, so normalise every input to
  // the canonical pipeline format before joining them.
  const filters = parts
    .map(
      (_, i) =>
        `[${i}:a]aresample=${SAMPLE_RATE},aformat=sample_fmts=s16:channel_layouts=mono[a${i}]`,
    )
    .join(';');
  const join = parts.map((_, i) => `[a${i}]`).join('');
  await runFfmpeg([
    '-y',
    '-loglevel',
    'error',
    ...inputs,
    '-filter_complex',
    `${filters};${join}concat=n=${parts.length}:v=0:a=1[out]`,
    '-map',
    '[out]',
    '-c:a',
    'pcm_s16le',
    outputPath,
  ]);
}

/**
 * Measures a recording's length by reading its container header with ffmpeg
 * (`ffmpeg -i file` prints the duration to stderr without decoding the audio).
 * Returns null when the length cannot be determined (also null when ffmpeg is
 * unavailable). Exported for tests.
 */
export async function probeDurationMs(filePath: string): Promise<number | null> {
  if (!ffmpegAvailable) return null;
  try {
    // No output file is requested, so ffmpeg exits non-zero after printing the
    // input metadata; the rejection below carries the stderr we need.
    await execFileAsync(ffmpegPath as string, ['-hide_banner', '-i', filePath], {
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    const error = err as FfmpegError;
    const match = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(error.stderr ?? '');
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
  }
  return null;
}
