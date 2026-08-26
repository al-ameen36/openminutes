import { describe, expect, it } from 'vitest';

import {
  fileExtension,
  formatDay,
  formatDayTime,
  formatEta,
  formatRelativeTime,
  formatSpeed,
  languageLabel,
  msToTimeInput,
  speakerDisplayName,
  speakerLabel,
  stripExt,
  timeInputToMs,
  titleFromFilename,
} from './format';

describe('msToTimeInput', () => {
  it('formats milliseconds to HH:MM:SS', () => {
    expect(msToTimeInput(0)).toBe('00:00:00');
    expect(msToTimeInput(1_000)).toBe('00:00:01');
    expect(msToTimeInput(62_000)).toBe('00:01:02');
    expect(msToTimeInput(3_742_000)).toBe('01:02:22');
    expect(msToTimeInput(3_600_000 * 10 + 61_000)).toBe('10:01:01');
  });

  it('returns 00:00:00 for invalid input', () => {
    expect(msToTimeInput(null)).toBe('00:00:00');
    expect(msToTimeInput(undefined)).toBe('00:00:00');
    expect(msToTimeInput(-1)).toBe('00:00:00');
    expect(msToTimeInput(Number.NaN)).toBe('00:00:00');
    expect(msToTimeInput(Number.POSITIVE_INFINITY)).toBe('00:00:00');
  });

  it('floors sub-second precision', () => {
    expect(msToTimeInput(1_999)).toBe('00:00:01');
  });
});

describe('timeInputToMs', () => {
  it('parses HH:MM:SS and MM:SS', () => {
    expect(timeInputToMs('01:02:03')).toBe(3_723_000);
    expect(timeInputToMs('01:02')).toBe(62_000);
    expect(timeInputToMs('00:00:00')).toBe(0);
    expect(timeInputToMs('100:00:00')).toBe(360_000_000);
  });

  it('returns null for invalid input', () => {
    expect(timeInputToMs('')).toBeNull();
    expect(timeInputToMs('abc')).toBeNull();
    expect(timeInputToMs('1:60:00')).toBeNull();
    expect(timeInputToMs('1:00:60')).toBeNull();
    expect(timeInputToMs('not-a-time')).toBeNull();
  });

  it('trims whitespace', () => {
    expect(timeInputToMs(' 01:02 ')).toBe(62_000);
  });
});

describe('stripExt', () => {
  it('removes the last extension', () => {
    expect(stripExt('meeting.mp3')).toBe('meeting');
    expect(stripExt('archive.tar.gz')).toBe('archive.tar');
    expect(stripExt('noext')).toBe('noext');
    expect(stripExt('.hidden')).toBe('.hidden');
  });
});

describe('fileExtension', () => {
  it('returns lowercased extension with dot', () => {
    expect(fileExtension('meeting.MP3')).toBe('.mp3');
    expect(fileExtension('recording')).toBe('');
    expect(fileExtension('archive.tar.gz')).toBe('.gz');
  });
});

describe('formatSpeed', () => {
  it('formats bytes per second', () => {
    expect(formatSpeed(1_200_000)).toMatch(/\/s$/);
    expect(formatSpeed(0)).toMatch(/\/s$/);
  });

  it('returns empty for invalid', () => {
    expect(formatSpeed(null)).toBe('');
    expect(formatSpeed(undefined)).toBe('');
    expect(formatSpeed(-1)).toBe('');
    expect(formatSpeed(Number.NaN)).toBe('');
  });
});

describe('formatEta', () => {
  it('formats seconds left', () => {
    expect(formatEta(12)).toBe('~12s left');
    expect(formatEta(142)).toBe('~2m 22s left');
    expect(formatEta(60)).toBe('~1m 0s left');
  });

  it('returns empty for invalid', () => {
    expect(formatEta(null)).toBe('');
    expect(formatEta(-1)).toBe('');
    expect(formatEta(Number.NaN)).toBe('');
  });

  it('ceils fractional seconds', () => {
    expect(formatEta(0.1)).toBe('~1s left');
  });
});

describe('titleFromFilename', () => {
  it('strips extension and normalizes separators', () => {
    expect(titleFromFilename('my_meeting-2024.mp3')).toBe('my meeting 2024');
    expect(titleFromFilename('recording   test__file.ogg')).toBe('recording test file');
    expect(titleFromFilename('simple')).toBe('simple');
  });
});

describe('languageLabel', () => {
  it('maps known codes', () => {
    expect(languageLabel('en')).toBe('English');
    expect(languageLabel('en-US')).toBe('English (US)');
    expect(languageLabel('fr')).toBe('French');
    expect(languageLabel('ja')).toBe('Japanese');
  });

  it('uppercases unknown codes and handles null', () => {
    expect(languageLabel('xx')).toBe('XX');
    expect(languageLabel(null)).toBeNull();
    expect(languageLabel('')).toBeNull();
  });
});

describe('formatDay', () => {
  it('formats ISO to en-GB day', () => {
    expect(formatDay('2026-08-12T14:32:00.000Z')).toMatch(/12 Aug 2026/);
  });

  it('returns empty for invalid', () => {
    expect(formatDay('not-a-date')).toBe('');
    expect(formatDay('')).toBe('');
  });
});

describe('formatDayTime', () => {
  it('formats ISO to en-GB day+time', () => {
    expect(formatDayTime('2026-08-12T14:32:00.000Z')).toMatch(/12 Aug 2026/);
  });

  it('returns empty for invalid', () => {
    expect(formatDayTime('bad')).toBe('');
  });
});

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-08-12T12:00:00.000Z');

  it('returns just now for recent', () => {
    expect(formatRelativeTime('2026-08-12T11:59:30.000Z', now)).toBe('just now');
  });

  it('returns minutes ago', () => {
    expect(formatRelativeTime('2026-08-12T11:53:00.000Z', now)).toBe('7m ago');
  });

  it('returns hours ago', () => {
    expect(formatRelativeTime('2026-08-12T09:00:00.000Z', now)).toBe('3h ago');
  });

  it('returns days ago', () => {
    expect(formatRelativeTime('2026-08-10T12:00:00.000Z', now)).toBe('2d ago');
  });

  it('falls back to date for older', () => {
    expect(formatRelativeTime('2026-07-01T12:00:00.000Z', now)).toMatch(/Jul 2026/);
  });

  it('returns empty for invalid', () => {
    expect(formatRelativeTime('bad', now)).toBe('');
  });
});

describe('speakerLabel', () => {
  it('formats S-prefixed labels', () => {
    expect(speakerLabel('S1')).toBe('Speaker 1');
    expect(speakerLabel('S12')).toBe('Speaker 12');
    expect(speakerLabel('speaker-3')).toBe('Speaker 3');
  });

  it('leaves non-numeric untouched', () => {
    expect(speakerLabel('John')).toBe('John');
  });
});

describe('speakerDisplayName', () => {
  it('prefers override, then detected, then fallback', () => {
    expect(speakerDisplayName('S1', { S1: 'Alice' }, 'Bob')).toBe('Alice');
    expect(speakerDisplayName('S1', {}, 'Bob')).toBe('Bob');
    expect(speakerDisplayName('S1', {}, null)).toBe('Speaker 1');
    expect(speakerDisplayName('S1', {}, undefined)).toBe('Speaker 1');
  });
});
