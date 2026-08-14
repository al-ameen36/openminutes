import { describe, expect, it, vi } from 'vitest';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

vi.mock('~/server/config', () => ({
  config: {
    storage: { dir: '/tmp/openminutes-convert-test' },
  },
}));

import { AudioConvertError, mergeSchedule, readWavInfo, SAMPLE_RATE } from './convert';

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

describe('mergeSchedule', () => {
  it('pads gaps between parts and reports the timeline duration', async () => {
    const a = await writeWav('merge-a.wav', wavBytes(1)); // 1s
    const b = await writeWav('merge-b.wav', wavBytes(2)); // 2s

    const merged = await mergeSchedule([
      { path: a, startOffsetMs: 0 },
      { path: b, startOffsetMs: 5_000 },
    ]);

    const bytes = await readFile(merged.path);
    // 44-byte header; data = partA + 4s gap + partB = 32000 + 128000 + 64000.
    expect(bytes.length).toBe(44 + 32000 + 128000 + 64000);
    expect(bytes.readUInt32LE(40)).toBe(32000 + 128000 + 64000); // data chunk size
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8); // RIFF size
    expect(merged.durationMs).toBe(7_000);
  });

  it('joins adjacent parts back-to-back when offsets are contiguous', async () => {
    const c = await writeWav('merge-c.wav', wavBytes(1));
    const d = await writeWav('merge-d.wav', wavBytes(1));
    const merged = await mergeSchedule([
      { path: c, startOffsetMs: 0 },
      { path: d, startOffsetMs: 1_000 },
    ]);
    const bytes = await readFile(merged.path);
    expect(merged.durationMs).toBe(2_000);
    expect(bytes.readUInt32LE(40)).toBe(64_000);
  });

  it('skips a non-canonical WAV header when the data chunk is not at byte 44', async () => {
    // A WAV with a trailing LIST chunk before data: samples start past 44.
    const tail = Buffer.concat([Buffer.from('LIST\x0c\x00\x00\x00INFO'), Buffer.alloc(8)]);
    const base = wavBytes(1);
    const withExtra = Buffer.concat([base.subarray(0, 36), tail, base.subarray(36)]);
    const e = await writeWav('merge-extra.wav', withExtra);
    const merged = await mergeSchedule([{ path: e, startOffsetMs: 0 }]);
    const bytes = await readFile(merged.path);
    expect(merged.durationMs).toBe(1_000);
    expect(bytes.readUInt32LE(40)).toBe(32_000);
  });

  it('rejects an overlapping schedule with the overlap code', async () => {
    const e = await writeWav('merge-overlap.wav', wavBytes(2));
    const promise = mergeSchedule([
      { path: e, startOffsetMs: 0 },
      { path: e, startOffsetMs: 1_000 },
    ]);
    await expect(promise).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(AudioConvertError);
      return (err as AudioConvertError).code === 'overlap';
    });
  });
});
