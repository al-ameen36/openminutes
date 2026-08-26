import { describe, expect, it } from 'vitest';

import { minutesExportName } from './minutesExport';
import type { MeetingMinutes } from '~/shared/types';

const minutes = (title: string): MeetingMinutes => ({
  title,
  date: null,
  durationMs: 1000,
  language: 'en',
  participants: [],
  discussionPoints: [],
  decisions: [],
  actionItems: [],
  conclusions: [],
});

describe('minutesExportName', () => {
  it('appends html extension', () => {
    expect(minutesExportName(minutes('My Meeting'), 'html')).toBe('my-meeting.html');
  });

  it('appends docx extension', () => {
    expect(minutesExportName(minutes('My Meeting'), 'docx')).toBe('my-meeting.docx');
  });

  it('falls back to minutes for empty title', () => {
    expect(minutesExportName(minutes(''), 'html')).toBe('minutes.html');
  });
});
