import { describe, expect, it } from 'vitest';

import { minutesFilename } from './minutesTemplates';
import type { MeetingMinutes } from '~/shared/types';

function minutes(partial: Partial<MeetingMinutes> = {}): MeetingMinutes {
  return {
    title: 'Standup',
    date: { text: '12 Aug 2026', certainty: 'exact' },
    durationMs: 420_000,
    language: 'en',
    participants: [
      { label: 'S1', name: 'Sarah' },
      { label: 'S2', name: null },
    ],
    discussionPoints: [
      { id: 'd1', text: 'We discussed the launch timeline.', speaker: 'S1', refId: 0 },
    ],
    decisions: [{ id: 'x1', text: 'Decided to ship next week.', speaker: 'S2', refId: 1 }],
    actionItems: [
      { id: 'a1', task: 'Sarah will draft the memo.', owner: 'Sarah', speaker: 'S1', refId: 2 },
    ],
    conclusions: [{ id: 'c1', text: 'Meeting adjourned.', speaker: null, refId: 3 }],
    ...partial,
  };
}

describe('minutesFilename', () => {
  it('slugs the title and defaults when empty', () => {
    expect(minutesFilename(minutes())).toBe('standup');
    expect(minutesFilename(minutes({ title: '  ' }))).toBe('minutes');
  });
});
