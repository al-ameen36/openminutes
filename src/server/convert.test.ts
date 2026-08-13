import { describe, expect, it, vi } from 'vitest';

vi.mock('~/server/config', () => ({
  config: {
    audio: { ffmpeg: 'openminutes-no-such-ffmpeg-binary' },
    storage: { dir: '/tmp/openminutes-convert-test' },
  },
}));

import { AudioConvertError, toSpeechWav } from './convert';

describe('toSpeechWav', () => {
  it('reports a missing ffmpeg binary with notFound true', async () => {
    const promise = toSpeechWav('/tmp/openminutes-convert-test/input.wav');
    await expect(promise).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(AudioConvertError);
      return (err as AudioConvertError).notFound === true;
    });
  });
});
