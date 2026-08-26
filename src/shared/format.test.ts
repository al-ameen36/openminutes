import { describe, expect, it } from 'vitest';

import { esc, formatBytes, formatMs } from './format';

describe('formatMs', () => {
  it('formats milliseconds to M:SS or H:MM:SS', () => {
    expect(formatMs(0)).toBe('0:00');
    expect(formatMs(62_000)).toBe('1:02');
    expect(formatMs(3_742_000)).toBe('1:02:22');
    expect(formatMs(3_600_000)).toBe('1:00:00');
  });

  it('returns empty for invalid', () => {
    expect(formatMs(null)).toBe('');
    expect(formatMs(undefined)).toBe('');
    expect(formatMs(-1)).toBe('');
    expect(formatMs(Number.NaN)).toBe('');
  });

  it('rounds to nearest second', () => {
    expect(formatMs(1_499)).toBe('0:01');
    expect(formatMs(1_500)).toBe('0:02');
  });
});

describe('formatBytes', () => {
  it('formats bytes with units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1_200)).toBe('1.17 KB');
    expect(formatBytes(900 * 1024 * 1024)).toMatch(/900 MB/);
    expect(formatBytes(1024)).toBe('1.00 KB');
  });

  it('returns empty for invalid', () => {
    expect(formatBytes(null)).toBe('');
    expect(formatBytes(undefined)).toBe('');
    expect(formatBytes(-1)).toBe('');
    expect(formatBytes(Number.NaN)).toBe('');
  });
});

describe('esc', () => {
  it('escapes html entities', () => {
    expect(esc('&<>')).toBe('&amp;&lt;&gt;');
    expect(esc('"\'')).toBe('&quot;&#39;');
    expect(esc('hello')).toBe('hello');
    expect(esc('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
  });
});
