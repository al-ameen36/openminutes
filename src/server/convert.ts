import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

import { config } from '~/server/config';
import { formatMs } from '~/shared/format';

/** The transcription pipeline speaks one, consistent format: 16 kHz mono s16. */
export const SAMPLE_RATE = 16_000;
export const CHANNELS = 1;
export const BYTES_PER_SAMPLE = 2; // s16le
export const WAV_HEADER_BYTES = 44;
const BYTES_PER_SECOND = SAMPLE_RATE * CHANNELS * BYTES_PER_SAMPLE; // 32000
/** 32000 B/s -> exactly 32 bytes per millisecond. */
const BYTES_PER_MS = BYTES_PER_SECOND / 1000;

export class AudioConvertError extends Error {
  /** 'overlap' when the timeline itself is invalid (parts overlapping). */
  readonly code?: 'overlap';
  constructor(message: string, code?: 'overlap') {
    super(message);
    this.name = 'AudioConvertError';
    this.code = code;
  }
}

/** Message for a recording that starts before the previous section ends. */
export function overlapMessage(startMs: number, cursorMs: number, filename?: string): string {
  const subject = filename
    ? `"${filename}" starts at ${formatMs(startMs)}, overlapping the previous section which ends at ${formatMs(cursorMs)}`
    : `A recording starting at ${formatMs(startMs)} overlaps the previous section, which ends at ${formatMs(cursorMs)}`;
  return `${subject}. Set its continue-at time to ${formatMs(cursorMs)} or later.`;
}

export type WavInfo = {
  /** Byte offset where the audio samples start in the file. */
  dataOffset: number;
  /** Number of audio bytes in the data chunk. */
  dataBytes: number;
  durationMs: number;
};

/** Reads `length` bytes at `position`, looping until the buffer is full. */
async function readAt(
  handle: Awaited<ReturnType<typeof open>>,
  buffer: Buffer,
  position: number,
): Promise<number> {
  let read = 0;
  while (read < buffer.length) {
    const { bytesRead } = await handle.read(buffer, read, buffer.length - read, position + read);
    if (bytesRead === 0) break;
    read += bytesRead;
  }
  return read;
}

/**
 * Validates an upload against the pipeline's canonical format (16 kHz mono
 * s16 PCM WAV) and reports where its samples live so parts can be merged
 * byte-for-byte without re-encoding. Uploads are cleaned in the browser before
 * they reach the server, so every part is expected to be in this shape — files
 * that are not WAV at all are rejected here (a single such part can still be
 * sent to Speechmatics as-is, which handles common formats itself).
 */
export async function readWavInfo(path: string): Promise<WavInfo> {
  const handle = await open(path, 'r');
  try {
    const riff = Buffer.alloc(12);
    if ((await readAt(handle, riff, 0)) < 12) {
      throw new AudioConvertError('The file is too short to be audio.');
    }
    if (riff.toString('ascii', 0, 4) !== 'RIFF' || riff.toString('ascii', 8, 12) !== 'WAVE') {
      throw new AudioConvertError('The file is not a WAV recording.');
    }

    let offset = 12;
    let dataOffset = -1;
    let dataBytes = -1;
    let hasFormat = false;
    for (let i = 0; i < 64; i++) {
      const header = Buffer.alloc(8);
      if ((await readAt(handle, header, offset)) < 8) break;
      const id = header.toString('ascii', 0, 4);
      const size = header.readUInt32LE(4);
      const content = offset + 8;
      if (id === 'fmt ') {
        const fmt = Buffer.alloc(Math.min(size, 40));
        await readAt(handle, fmt, content);
        const audioFormat = fmt.readUInt16LE(0);
        const channels = fmt.readUInt16LE(2);
        const sampleRate = fmt.readUInt32LE(4);
        const bitsPerSample = fmt.readUInt16LE(14);
        if (audioFormat !== 1) {
          throw new AudioConvertError('The file is compressed, not raw PCM audio.');
        }
        if (
          channels !== CHANNELS ||
          sampleRate !== SAMPLE_RATE ||
          bitsPerSample !== BYTES_PER_SAMPLE * 8
        ) {
          throw new AudioConvertError('The file is not 16 kHz mono 16-bit audio.');
        }
        hasFormat = true;
      } else if (id === 'data') {
        dataOffset = content;
        dataBytes = size;
        break;
      }
      // Chunks are word-aligned (an odd size is padded with a pad byte).
      offset = content + size + (size % 2);
    }

    if (!hasFormat) throw new AudioConvertError('The file is missing its audio format.');
    if (dataOffset < 0) throw new AudioConvertError('The file has no audio data.');
    return {
      dataOffset,
      dataBytes,
      durationMs: Math.round(dataBytes / BYTES_PER_SECOND) * 1000,
    };
  } finally {
    await handle.close();
  }
}

export type MergeSchedulePart = {
  /** Absolute path to a canonical 16 kHz mono s16 WAV file. */
  path: string;
  /** Where this part starts on the meeting timeline, in ms. */
  startOffsetMs: number;
};

/**
 * Concatenates timeline-ordered WAV parts into a single WAV, padding each gap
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
  const schedule: { path: string; padBytes: number; dataOffset: number; dataBytes: number }[] = [];
  for (const part of parts) {
    const startMs = Math.max(0, Math.round(part.startOffsetMs));
    if (startMs < cursorMs) {
      throw new AudioConvertError(overlapMessage(startMs, cursorMs), 'overlap');
    }
    const padBytes = Math.round((startMs - cursorMs) * BYTES_PER_MS);
    const info = await readWavInfo(part.path);
    schedule.push({
      path: part.path,
      padBytes,
      dataOffset: info.dataOffset,
      dataBytes: info.dataBytes,
    });
    cursorMs = startMs + info.durationMs;
  }

  const workDir = config.storage.dir;
  const outPath = join(workDir, `${randomUUID()}-merged.wav`);
  const totalBytes =
    WAV_HEADER_BYTES + schedule.reduce((sum, p) => sum + p.padBytes + p.dataBytes, 0);

  await writeMergedWav(outPath, schedule, totalBytes);
  return { path: outPath, durationMs: cursorMs };
}

async function writeMergedWav(
  outPath: string,
  schedule: { path: string; padBytes: number; dataOffset: number; dataBytes: number }[],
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
      await pipeline(
        createReadStream(entry.path, {
          start: entry.dataOffset,
          end: entry.dataOffset + entry.dataBytes - 1,
        }),
        ws,
        { end: false },
      );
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

export function wavHeader(dataBytes: number, totalBytes: number): Buffer {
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
