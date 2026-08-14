import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

import { config } from '~/server/config';

/** The transcription pipeline speaks one, consistent format: 16 kHz mono s16. */
export const SAMPLE_RATE = 16_000;
const CHANNELS = 1;
const BYTES_PER_SAMPLE = 2; // s16le
const BYTES_PER_SECOND = SAMPLE_RATE * CHANNELS * BYTES_PER_SAMPLE; // 32000
/** 32000 B/s -> exactly 32 bytes per millisecond. */
const BYTES_PER_MS = BYTES_PER_SECOND / 1000;

export class AudioConvertError extends Error {
  /** True when the ffmpeg binary itself was missing (vs. it failing to decode). */
  readonly notFound: boolean;
  /** 'overlap' when the timeline itself is invalid (parts overlapping). */
  readonly code?: 'overlap';
  constructor(message: string, notFound = false, code?: 'overlap') {
    super(message);
    this.name = 'AudioConvertError';
    this.notFound = notFound;
    this.code = code;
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

/**
 * Decodes an upload to the canonical 16 kHz mono s16 raw PCM, returning the
 * decoded file and its duration (derived from the byte count). Raw PCM — not a
 * WAV — so parts can be concatenated byte-for-byte without container headers
 * in the way.
 */
export async function toRawSpeech(
  inputPath: string,
): Promise<{ path: string; durationMs: number }> {
  const workDir = config.storage.dir;
  await mkdir(workDir, { recursive: true });

  const outPath = join(workDir, `${randomUUID()}-16k.pcm`);
  await run(config.audio.ffmpeg, [
    '-y',
    '-i',
    inputPath,
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    String(CHANNELS),
    '-f',
    's16le',
    outPath,
  ]);
  const info = await stat(outPath);
  return { path: outPath, durationMs: Math.round(info.size / BYTES_PER_SECOND) * 1000 };
}

export type MergeSchedulePart = {
  /** Absolute path to a canonical 16 kHz mono s16 PCM file. */
  path: string;
  /** Where this part starts on the meeting timeline, in ms. */
  startOffsetMs: number;
};

/**
 * Concatenates timeline-ordered PCM parts into a single WAV, padding each gap
 * between a part's start offset and the previous section's end with digital
 * silence. Timestamps in the transcript then reflect the meeting timeline
 * (including any user-chosen gaps), not the raw audio length.
 *
 * The schedule must not overlap: a part may not start before the previous one
 * ends. Throws AudioConvertError otherwise.
 */
export async function mergeSchedule(
  parts: MergeSchedulePart[],
): Promise<{ path: string; durationMs: number }> {
  if (parts.length === 0) {
    throw new AudioConvertError('A meeting needs at least one audio part.');
  }

  let cursorMs = 0;
  const schedule: { path: string; padBytes: number; bytes: number }[] = [];
  for (const part of parts) {
    const startMs = Math.max(0, Math.round(part.startOffsetMs));
    if (startMs < cursorMs) {
      throw new AudioConvertError(
        `A recording starting at ${formatMs(startMs)} overlaps the previous section, which ends at ${formatMs(cursorMs)}. Set its continue-at time to ${formatMs(cursorMs)} or later.`,
        false,
        'overlap',
      );
    }
    const padBytes = Math.round((startMs - cursorMs) * BYTES_PER_MS);
    const info = await stat(part.path);
    schedule.push({ path: part.path, padBytes, bytes: info.size });
    cursorMs = startMs + Math.round(info.size / BYTES_PER_SECOND) * 1000;
  }

  const workDir = config.storage.dir;
  const outPath = join(workDir, `${randomUUID()}-merged.wav`);
  const totalBytes = WAV_HEADER_BYTES + schedule.reduce((sum, p) => sum + p.padBytes + p.bytes, 0);

  await writeMergedWav(outPath, schedule, totalBytes);
  return { path: outPath, durationMs: cursorMs };
}

const WAV_HEADER_BYTES = 44;

async function writeMergedWav(
  outPath: string,
  schedule: { path: string; padBytes: number; bytes: number }[],
  totalBytes: number,
): Promise<void> {
  const ws = createWriteStream(outPath);
  try {
    const dataBytes = totalBytes - WAV_HEADER_BYTES;
    ws.write(wavHeader(dataBytes, totalBytes));

    for (const entry of schedule) {
      if (entry.padBytes > 0) {
        await pipeline(zeros(entry.padBytes), ws, { end: false });
      }
      await pipeline(createReadStream(entry.path), ws, { end: false });
    }
    ws.end();
  } finally {
    // Any early error above leaves a partially written file; the caller's
    // cleanup unlinks outPath regardless.
  }
}

/** A Readable of `length` bytes of digital silence (zeros). */
function zeros(length: number): NodeJS.ReadableStream {
  const chunk = Buffer.alloc(1 << 16);
  let remaining = length;
  return Readable.from(
    (async function* () {
      while (remaining > 0) {
        const n = Math.min(remaining, chunk.length);
        remaining -= n;
        yield chunk.subarray(0, n);
      }
    })(),
  );
}

function wavHeader(dataBytes: number, totalBytes: number): Buffer {
  const buf = Buffer.alloc(WAV_HEADER_BYTES);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(totalBytes - 8, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(BYTES_PER_SECOND, 28);
  buf.writeUInt16LE(CHANNELS * BYTES_PER_SAMPLE, 32); // block align
  buf.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

function formatMs(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${s}`;
}
