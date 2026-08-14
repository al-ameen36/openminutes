import { createReadStream } from 'node:fs';
import { open, unlink } from 'node:fs/promises';

import { AudioConvertError, SAMPLE_RATE } from './convert';

const CHANNELS = 1;
const BYTES_PER_SAMPLE = 2; // s16le
const WAV_HEADER_BYTES = 44;

/** Client-encoded Opus parts arrive as .ogg/.opus; these are decoded first. */
export function isOggOpusPath(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith('.ogg') || lower.endsWith('.opus');
}

/**
 * Decodes an Ogg Opus recording into the pipeline's canonical 16 kHz mono s16
 * WAV, streaming so multi-hour meetings stay within bounded memory. Used for
 * parts the client re-encodes to Opus to shrink uploads; the decoded WAV then
 * feeds the normal duration/merge/transcribe path unchanged. On failure the
 * partial output is removed and an AudioConvertError is thrown.
 */
export async function decodeOpusToWav(inputPath: string, outputPath: string): Promise<void> {
  const { OggOpusDecoder } = await import('ogg-opus-decoder');
  // The package's shipped types omit `sampleRate`, but the runtime accepts it
  // and decodes straight to the requested rate (no manual resampling needed).
  const decoder = new OggOpusDecoder({
    sampleRate: SAMPLE_RATE,
  } as ConstructorParameters<typeof OggOpusDecoder>[0] & { sampleRate?: number });
  await decoder.ready;

  const handle = await open(outputPath, 'w').catch(() => null);
  if (!handle) {
    throw new AudioConvertError(`Could not write the decoded audio for "${inputPath}".`);
  }

  let dataBytes = 0;
  let offset = WAV_HEADER.length;
  try {
    // Header with placeholder sizes; patched once the data length is known.
    await handle.write(WAV_HEADER, 0, WAV_HEADER.length, 0);

    const stream = createReadStream(inputPath, { highWaterMark: 256 * 1024 });
    for await (const chunk of stream) {
      const written = await writeDecoded(handle, await decoder.decode(chunk), offset);
      offset += written;
      dataBytes += written;
    }
    const tail = await writeDecoded(handle, await decoder.flush(), offset);
    offset += tail;
    dataBytes += tail;

    // Nothing decodable means the input wasn't an Ogg Opus recording.
    if (dataBytes === 0) {
      throw new AudioConvertError(`The recording "${inputPath}" is not playable audio.`);
    }

    const riffSize = Buffer.alloc(4);
    riffSize.writeUInt32LE(36 + dataBytes, 0);
    await handle.write(riffSize, 0, 4, 4);
    const dataSize = Buffer.alloc(4);
    dataSize.writeUInt32LE(dataBytes, 0);
    await handle.write(dataSize, 0, 4, 40);
  } catch (err) {
    await unlink(outputPath).catch(() => {});
    if (err instanceof AudioConvertError) throw err;
    throw new AudioConvertError(`The recording "${inputPath}" is not playable audio.`);
  } finally {
    decoder.free();
    await handle.close();
  }
}

/**
 * Appends one decoded chunk to the WAV as 16-bit PCM samples. Decoded output is
 * Float32 in [-1, 1] at SAMPLE_RATE; channels are mixed down to mono. The
 * Int16Array buffer is written verbatim — native-endian on the platforms this
 * runs on (x86/arm, little-endian), matching WAV's s16le layout.
 */
async function writeDecoded(
  handle: Awaited<ReturnType<typeof open>>,
  decoded: { samplesDecoded?: number; channelData?: Float32Array[] },
  position: number,
): Promise<number> {
  const samples = decoded.samplesDecoded ?? 0;
  const channelData = decoded.channelData;
  if (samples <= 0 || !channelData || channelData.length === 0) return 0;

  const channels = channelData.length;
  const int16 = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += channelData[c][i] ?? 0;
    const v = Math.max(-1, Math.min(1, sum / channels));
    int16[i] = Math.round(v * 32767);
  }

  const pcm = Buffer.from(int16.buffer);
  await writeAll(handle, pcm, position);
  return pcm.length;
}

/** Writes the whole buffer at an explicit position (positional writes never
 *  advance the file position, so the caller tracks the data offset itself). */
async function writeAll(
  handle: Awaited<ReturnType<typeof open>>,
  buffer: Buffer,
  position: number,
): Promise<void> {
  let written = 0;
  while (written < buffer.length) {
    const { bytesWritten } = await handle.write(
      buffer,
      written,
      buffer.length - written,
      position + written,
    );
    if (bytesWritten === 0) throw new Error('Short write while decoding audio.');
    written += bytesWritten;
  }
}

/** Canonical RIFF/WAVE header: PCM, mono, 16 kHz, s16le, 44 bytes total. */
const WAV_HEADER = (() => {
  const buf = Buffer.alloc(WAV_HEADER_BYTES);
  buf.write('RIFF', 0, 'ascii');
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // audio format: PCM
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * CHANNELS * BYTES_PER_SAMPLE, 28); // byte rate
  buf.writeUInt16LE(CHANNELS * BYTES_PER_SAMPLE, 32); // block align
  buf.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  return buf;
})();
