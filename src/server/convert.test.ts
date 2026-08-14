import { describe, expect, it, vi } from 'vitest';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

vi.mock('~/server/config', () => ({
  config: {
    audio: { ffmpeg: 'openminutes-no-such-ffmpeg-binary', denoise: true },
    storage: { dir: '/tmp/openminutes-convert-test' },
  },
}));

import { AudioConvertError, mergeSchedule, toRawSpeech } from './convert';

const TEST_DIR = '/tmp/openminutes-convert-test';

/** Writes `seconds` of silent 16 kHz mono s16 PCM. */
async function pcm(seconds: number, path: string): Promise<void> {
  await mkdir(TEST_DIR, { recursive: true });
  await writeFile(path, Buffer.alloc(Math.round(seconds * 32_000)));
}

describe('toRawSpeech', () => {
  it('reports a missing ffmpeg binary with notFound true', async () => {
    const promise = toRawSpeech(join(TEST_DIR, 'input.wav'));
    await expect(promise).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(AudioConvertError);
      return (err as AudioConvertError).notFound === true;
    });
  });
});

describe('mergeSchedule', () => {
  it('pads gaps between parts and reports the timeline duration', async () => {
    await pcm(1, join(TEST_DIR, 'a.pcm')); // 1s
    await pcm(2, join(TEST_DIR, 'b.pcm')); // 2s

    const merged = await mergeSchedule([
      { path: join(TEST_DIR, 'a.pcm'), startOffsetMs: 0 },
      { path: join(TEST_DIR, 'b.pcm'), startOffsetMs: 5_000 },
    ]);

    const bytes = await readFile(merged.path);
    // 44-byte header; data = partA + 4s gap + partB = 32000 + 128000 + 64000.
    expect(bytes.length).toBe(44 + 32000 + 128000 + 64000);
    expect(bytes.readUInt32LE(40)).toBe(32000 + 128000 + 64000); // data chunk size
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8); // RIFF size
    expect(merged.durationMs).toBe(7_000);
  });

  it('joins adjacent parts back-to-back when offsets are contiguous', async () => {
    await pcm(1, join(TEST_DIR, 'c.pcm'));
    await pcm(1, join(TEST_DIR, 'd.pcm'));
    const merged = await mergeSchedule([
      { path: join(TEST_DIR, 'c.pcm'), startOffsetMs: 0 },
      { path: join(TEST_DIR, 'd.pcm'), startOffsetMs: 1_000 },
    ]);
    const bytes = await readFile(merged.path);
    expect(merged.durationMs).toBe(2_000);
    expect(bytes.readUInt32LE(40)).toBe(64_000);
  });

  it('rejects an overlapping schedule with the overlap code', async () => {
    await pcm(2, join(TEST_DIR, 'e.pcm'));
    const promise = mergeSchedule([
      { path: join(TEST_DIR, 'e.pcm'), startOffsetMs: 0 },
      { path: join(TEST_DIR, 'e.pcm'), startOffsetMs: 1_000 },
    ]);
    await expect(promise).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(AudioConvertError);
      return (err as AudioConvertError).code === 'overlap';
    });
  });
});
