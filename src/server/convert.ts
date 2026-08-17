import { open } from 'node:fs/promises';

import { formatMs } from '~/shared/format';

/** The canonical pipeline format. Uploads are transcribed as-is, but parts
 * that already match this shape can report their exact length from the header. */
export const SAMPLE_RATE = 16_000;
export const CHANNELS = 1;
export const BYTES_PER_SAMPLE = 2; // s16le
export const WAV_HEADER_BYTES = 44;
const BYTES_PER_SECOND = SAMPLE_RATE * CHANNELS * BYTES_PER_SAMPLE; // 32000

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
