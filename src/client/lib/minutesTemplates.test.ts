import { describe, expect, it } from 'vitest';

import { buildMinutesHtml, minutesFilename } from './minutesTemplates';
import { formatMs } from './format';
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
    expect(minutesFilename(minutes())).toBe('standup.html');
    expect(minutesFilename(minutes({ title: '  ' }))).toBe('minutes.html');
  });
});

describe('buildMinutesHtml', () => {
  it('emits a complete printable document with the title', () => {
    const html = buildMinutesHtml({ template: 'compact', minutes: minutes(), speakerNames: {} });
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<title>Standup</title>');
    expect(html).toContain('@page { size: A4');
    expect(html).toContain('</body>\n</html>');
  });

  it('escapes unsafe content', () => {
    const evil = minutes({
      title: 'A <b>test</b> & "quote"',
      actionItems: [
        { id: 'a', task: 'Fix <script>alert(1)</script>', owner: null, speaker: null, refId: null },
      ],
    });
    const html = buildMinutesHtml({ template: 'compact', minutes: evil, speakerNames: {} });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('A &lt;b&gt;test&lt;/b&gt;');
  });

  it('applies user speaker name overrides in both templates', () => {
    const overrides = { S2: 'Memphis' };
    const compact = buildMinutesHtml({
      template: 'compact',
      minutes: minutes(),
      speakerNames: overrides,
    });
    expect(compact).toContain('Memphis');
    const formal = buildMinutesHtml({
      template: 'formal',
      minutes: minutes(),
      speakerNames: overrides,
    });
    expect(formal).toContain('Memphis');
  });

  it('formal template uses decimal sections, an attendance table and placeholders', () => {
    const html = buildMinutesHtml({ template: 'formal', minutes: minutes(), speakerNames: {} });
    expect(html).toContain('class="attend"');
    expect(html).toContain('<th>NAME</th>');
    expect(html).toContain('<th>PHONE NUMBER</th>');
    expect(html).toContain('<th>DESIGNATION</th>');
    expect(html).toContain('<td>Sarah</td>');
    expect(html).toContain('1.0 ATTENDANCE');
    expect(html).toContain('2.0 DISCUSSION AND COMMENTS');
    expect(html).toContain('A. We discussed the launch timeline.');
    expect(html).toContain('DATE:');
    expect(html).toContain('[to be confirmed]');
    expect(html).not.toContain('<td>S1</td>');
  });

  it('prints the duration when present', () => {
    const html = buildMinutesHtml({ template: 'compact', minutes: minutes(), speakerNames: {} });
    expect(html).toContain(formatMs(420_000));
  });
});
