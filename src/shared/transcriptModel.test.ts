import { describe, expect, it } from 'vitest';

import { toParagraphs } from './transcriptModel';
import type { TranscriptSegment } from '~/shared/types';

function segment(
  startMs: number,
  endMs: number,
  speaker: string | null,
  text: string,
): TranscriptSegment {
  const words = text.split(/\s+/).map((t) => {
    // A trailing period belongs to its word's punctuation here, like the
    // json-v2 output does.
    const trailing = t.match(/([.,!?]+)$/);
    return {
      text: trailing ? t.slice(0, -trailing[1].length) : t,
      confidence: 1,
      punctuation: trailing ? trailing[1] : null,
    };
  });
  return { startMs, endMs, speaker, text, words };
}

describe('toParagraphs', () => {
  it('merges same-speaker segments inside the gap', () => {
    const out = toParagraphs([
      segment(0, 1000, 'S1', 'Hello there'),
      segment(1500, 2500, 'S1', 'and welcome'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe('Hello there and welcome');
  });

  it('splits on speaker changes', () => {
    const out = toParagraphs([segment(0, 1000, 'S1', 'Hello'), segment(1200, 2000, 'S2', 'Hi')]);
    expect(out).toHaveLength(2);
    expect(out[0].speaker).toBe('S1');
    expect(out[1].speaker).toBe('S2');
  });

  it('splits a long same-speaker turn into readable paragraphs', () => {
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
    const out = toParagraphs([segment(0, 200000, 'S1', text)]);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((p) => p.words.length <= 120)).toBe(true);
  });

  it('rebuilds text with punctuation when splitting long paragraphs', () => {
    const words = Array.from({ length: 130 }, (_, i) => `word${i}`);
    words[words.length - 1] = 'final.';
    const out = toParagraphs([segment(0, 130000, 'S1', words.join(' '))]);
    const last = out[out.length - 1];
    expect(last.text).toMatch(/final\.$/);
    expect(last.text.endsWith('final.')).toBe(true);
  });
});
