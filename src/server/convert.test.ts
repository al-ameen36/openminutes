import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { AudioConvertError, readWavInfo, SAMPLE_RATE } from './convert';

const TEST_DIR = '/tmp/openminutes-convert-test';

/** A canonical 16 kHz mono s16 WAV with `seconds` of silence. */
function wavBytes(seconds: number, options: { sampleRate?: number } = {}): Buffer {
  const rate = options.sampleRate ?? SAMPLE_RATE;
  const dataBytes = seconds * rate * 2;
  const total = 44 + dataBytes;
  const buf = Buffer.alloc(total);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(total - 8, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

async function writeWav(name: string, bytes: Buffer): Promise<string> {
  await mkdir(TEST_DIR, { recursive: true });
  const path = join(TEST_DIR, name);
  await writeFile(path, bytes);
  return path;
}

describe('readWavInfo', () => {
  it('parses a canonical WAV and derives its duration', async () => {
    const path = await writeWav('info-a.wav', wavBytes(2));
    const info = await readWavInfo(path);
    expect(info.dataOffset).toBe(44);
    expect(info.dataBytes).toBe(64_000);
    expect(info.durationMs).toBe(2_000);
  });

  it('rejects a file that is not a WAV', async () => {
    const path = await writeWav('info-not.wav', Buffer.from('not audio at all'));
    const promise = readWavInfo(path);
    await expect(promise).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(AudioConvertError);
      return (err as AudioConvertError).message.includes('not a WAV');
    });
  });

  it('rejects a WAV at the wrong sample rate', async () => {
    const path = await writeWav('info-44k.wav', wavBytes(1, { sampleRate: 44_100 }));
    const promise = readWavInfo(path);
    await expect(promise).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(AudioConvertError);
      return (err as AudioConvertError).message.includes('16 kHz');
    });
  });
});
