import { describe, expect, it } from 'vitest';

import { buildFfmpegArgs, CLEAN_AUDIO_FORMATS } from './cleanAudio';

const ogg = CLEAN_AUDIO_FORMATS.find((f) => f.value === 'ogg')!;
const wav = CLEAN_AUDIO_FORMATS.find((f) => f.value === 'wav')!;

describe('buildFfmpegArgs', () => {
  it('always downsamples to the canonical 16 kHz mono stream', () => {
    const args = buildFfmpegArgs({ inName: 'in.wav', outName: 'out.ogg', format: ogg });
    expect(args).toContain('-ar');
    expect(args[args.indexOf('-ar') + 1]).toBe('16000');
    expect(args).toContain('-ac');
    expect(args[args.indexOf('-ac') + 1]).toBe('1');
  });

  it('encodes with the selected format codec and output name', () => {
    for (const format of CLEAN_AUDIO_FORMATS) {
      const args = buildFfmpegArgs({
        inName: 'in.m4a',
        outName: `meeting${format.ext}`,
        format,
      });
      expect(args[args.indexOf('-c:a') + 1]).toBe(format.codec);
      expect(args.at(-1)).toBe(`meeting${format.ext}`);
    }
  });

  it('applies the default strength chain with both denoise stages', () => {
    const args = buildFfmpegArgs({ inName: 'a', outName: 'b', format: ogg });
    const filters = args[args.indexOf('-af') + 1];
    expect(filters).toContain('afftdn=nf=-25.0');
    expect(filters).toContain('anlmdn=s=0.0010');
  });

  it('scales the denoise stages monotonically and clamps strength', () => {
    const filterAt = (strength?: number) => {
      const args = buildFfmpegArgs({ inName: 'a', outName: 'b', format: ogg, strength });
      return args[args.indexOf('-af') + 1];
    };

    // 0 leaves the noise untouched but still downmixes and compresses.
    expect(filterAt(0)).not.toContain('afftdn');
    expect(filterAt(0)).toContain('aresample=16000');
    expect(filterAt(0)).toContain('acompressor');

    // Stronger cleaning = lower noise floor; out-of-range values clamp to [0,1].
    expect(filterAt(0.25)).toContain('nf=-35.0');
    expect(filterAt(1)).toContain('nf=-20.0');
    expect(filterAt(99)).toBe(filterAt(1));
    expect(filterAt(-3)).toBe(filterAt(0));
  });

  it('bitrates only lossy formats, clamped to 8..256 kbps around a 24 default', () => {
    const bitrateOf = (format: typeof ogg | typeof wav, bitrateKbps?: number) => {
      const args = buildFfmpegArgs({ inName: 'a', outName: 'b', format, bitrateKbps });
      const i = args.indexOf('-b:a');
      return i === -1 ? null : Number(args[i + 1].replace('k', ''));
    };

    expect(bitrateOf(wav, 64)).toBeNull();
    expect(bitrateOf(ogg)).toBe(24);
    expect(bitrateOf(ogg, 7)).toBe(8);
    expect(bitrateOf(ogg, 9999)).toBe(256);
    expect(bitrateOf(ogg, 48.6)).toBe(49);
  });
});
