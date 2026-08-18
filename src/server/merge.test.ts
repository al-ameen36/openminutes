import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { AudioConvertError, readWavInfo, SAMPLE_RATE } from './convert';
import { mergeParts, probeDurationMs } from './merge';

const TEST_DIR = '/tmp/openminutes-merge-test';
const OPUS_FIXTURE = fileURLToPath(new URL('./fixtures/sine-3s.ogg', import.meta.url));

/** A canonical 16 kHz mono s16 WAV with `seconds` of silence. */
function wavBytes(seconds: number): Buffer {
  const dataBytes = seconds * SAMPLE_RATE * 2;
  const total = 44 + dataBytes;
  const buf = Buffer.alloc(total);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(total - 8, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

async function writeWav(name: string, seconds: number): Promise<string> {
  await mkdir(TEST_DIR, { recursive: true });
  const path = join(TEST_DIR, name);
  await writeFile(path, wavBytes(seconds));
  return path;
}

describe('probeDurationMs', () => {
  it('reads a canonical WAV header', async () => {
    const path = await writeWav('a.wav', 2);
    await expect(probeDurationMs(path)).resolves.toBe(2_000);
  });

  it('reads a compressed recording', async () => {
    await expect(probeDurationMs(OPUS_FIXTURE)).resolves.toBe(3_010);
  });

  it('returns null for an unreadable file', async () => {
    await mkdir(TEST_DIR, { recursive: true });
    const path = join(TEST_DIR, 'garbage.wav');
    await writeFile(path, Buffer.from('not audio at all'));
    await expect(probeDurationMs(path)).resolves.toBeNull();
  });
});

describe('mergeParts', () => {
  it('concatenates parts into one canonical WAV of the summed length', async () => {
    const a = await writeWav('a.wav', 2);
    const b = await writeWav('b.wav', 1);
    const out = join(TEST_DIR, 'merged-2-1.wav');

    await mergeParts([{ filePath: a }, { filePath: b }], out);

    const info = await readWavInfo(out);
    expect(info.durationMs).toBe(3_000);
  });

  it('re-encodes mixed formats to the canonical pipeline format', async () => {
    const a = await writeWav('a.wav', 1);
    const out = join(TEST_DIR, 'merged-opus.wav');

    await mergeParts([{ filePath: a }, { filePath: OPUS_FIXTURE }], out);

    const info = await readWavInfo(out);
    expect(info.durationMs).toBe(4_000);
  });

  it('fails with a friendly error for an unreadable part', async () => {
    await mkdir(TEST_DIR, { recursive: true });
    const garbage = join(TEST_DIR, 'garbage.wav');
    await writeFile(garbage, Buffer.from('not audio at all'));
    const out = join(TEST_DIR, 'merged-garbage.wav');

    const promise = mergeParts([{ filePath: garbage }], out);
    await expect(promise).rejects.toBeInstanceOf(AudioConvertError);
    expect(existsSync(out)).toBe(false);
  });
});
