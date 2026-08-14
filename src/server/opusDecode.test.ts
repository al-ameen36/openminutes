import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readWavInfo } from './convert';
import { decodeOpusToWav, isOggOpusPath } from './opusDecode';

const FIXTURE = fileURLToPath(new URL('./fixtures/sine-3s.ogg', import.meta.url));
const THIS_FILE = fileURLToPath(import.meta.url);

describe('isOggOpusPath', () => {
  it('recognises the client-encoded containers', () => {
    expect(isOggOpusPath('meeting.ogg')).toBe(true);
    expect(isOggOpusPath('clip.OPUS')).toBe(true);
    expect(isOggOpusPath('meeting.wav')).toBe(false);
    expect(isOggOpusPath('meeting.mp3')).toBe(false);
  });
});

describe('decodeOpusToWav', () => {
  it('decodes the fixture into canonical 16 kHz mono s16 WAV', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'opus-decode-test-'));
    const out = join(dir, 'decoded.wav');

    await decodeOpusToWav(FIXTURE, out);

    // readWavInfo validates exactly the pipeline format (PCM, mono, 16 kHz, 16-bit).
    const info = await readWavInfo(out);
    expect(info.durationMs).toBeGreaterThan(2900);
    expect(info.durationMs).toBeLessThan(3100);
    expect(info.dataBytes).toBeGreaterThan(0);
  });

  it('removes its partial output and fails cleanly on non-Opus input', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'opus-decode-test-'));
    const out = join(dir, 'decoded.wav');

    await expect(decodeOpusToWav(THIS_FILE, out)).rejects.toThrow();
    // The partial file must not be left behind.
    await expect(import('node:fs/promises').then((fs) => fs.stat(out))).rejects.toThrow();
  });
});
