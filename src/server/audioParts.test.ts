import { describe, expect, it } from 'vitest';

import { isStoredJob, normaliseParts, toPublicPart } from './audioParts';
import type { StoredPart } from './audioParts';

describe('normaliseParts', () => {
  it('returns empty for null/undefined/non-object', () => {
    expect(normaliseParts(null)).toEqual([]);
    expect(normaliseParts(undefined)).toEqual([]);
    expect(normaliseParts({} as unknown as { audios: unknown })).toEqual([]);
  });

  it('normalises an audios array', () => {
    const parts = normaliseParts({
      audios: [
        { id: 'p1', filename: 'a.ogg', size: 100, filePath: '/tmp/a.ogg', startOffsetMs: 123 },
      ],
    });
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ id: 'p1', filename: 'a.ogg', startOffsetMs: 123 });
  });

  it('filters non-object entries and assigns defaults', () => {
    const parts = normaliseParts({
      audios: [null, 'bad', { filename: 'b.ogg' } as unknown as Record<string, unknown>],
    });
    expect(parts).toHaveLength(1);
    expect(parts[0].filename).toBe('b.ogg');
    expect(parts[0].id).toBeDefined();
  });

  it('handles legacy single-audio shape', () => {
    const parts = normaliseParts({ audio: { filename: 'legacy.ogg', size: 10 } });
    expect(parts).toHaveLength(1);
    expect(parts[0].startOffsetMs).toBe(0);
  });

  it('returns empty for legacy without filename', () => {
    expect(normaliseParts({ audio: { size: 10 } })).toEqual([]);
  });
});

describe('toPublicPart', () => {
  it('strips filePath and storagePath', () => {
    const stored: StoredPart = {
      id: 'p1',
      filename: 'a.ogg',
      size: 100,
      mimeType: 'audio/ogg',
      durationMs: 1000,
      startOffsetMs: 0,
      filePath: '/tmp/a.ogg',
      storagePath: 'bucket/a.ogg',
    };
    expect(toPublicPart(stored)).toEqual({
      id: 'p1',
      filename: 'a.ogg',
      size: 100,
      mimeType: 'audio/ogg',
      durationMs: 1000,
      startOffsetMs: 0,
    });
  });
});

describe('isStoredJob', () => {
  it('detects jobs with audios', () => {
    expect(isStoredJob({ audios: [{ filename: 'a.ogg' }] })).toBe(true);
    expect(isStoredJob({ audios: [] })).toBe(false);
  });

  it('detects legacy audio', () => {
    expect(isStoredJob({ audio: { filename: 'a.ogg' } })).toBe(true);
    expect(isStoredJob({ audio: {} })).toBe(false);
  });

  it('returns false for non-objects', () => {
    expect(isStoredJob(null)).toBe(false);
    expect(isStoredJob('bad')).toBe(false);
    expect(isStoredJob({})).toBe(false);
  });
});
