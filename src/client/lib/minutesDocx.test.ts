import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';

import { buildMarkdownDocxBlob, buildMinutesDocxBlob } from './minutesDocx';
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

async function unzip(blob: Blob): Promise<JSZip> {
  return JSZip.loadAsync(await blob.arrayBuffer());
}

describe('buildMinutesDocxBlob', () => {
  it('produces a valid Office Open XML package for both templates', async () => {
    for (const template of ['compact', 'formal'] as const) {
      const blob = await buildMinutesDocxBlob({
        template,
        minutes: minutes(),
        speakerNames: { S2: 'Memphis' },
      });
      expect(blob.type).toBe(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );

      const zip = await unzip(blob);
      for (const path of [
        '[Content_Types].xml',
        '_rels/.rels',
        'docProps/core.xml',
        'docProps/app.xml',
        'word/document.xml',
        'word/styles.xml',
        'word/_rels/document.xml.rels',
      ]) {
        expect(zip.file(path), path).toBeTruthy();
      }

      const document = await zip.file('word/document.xml')!.async('string');
      expect(document).toContain('<w:document');
      expect(document.toLowerCase()).toContain('standup');
    }
  });

  it('includes an attendance table only in the formal template', async () => {
    const compact = await unzip(
      await buildMinutesDocxBlob({ template: 'compact', minutes: minutes(), speakerNames: {} }),
    );
    const formal = await unzip(
      await buildMinutesDocxBlob({ template: 'formal', minutes: minutes(), speakerNames: {} }),
    );
    const compactDoc = await compact.file('word/document.xml')!.async('string');
    const formalDoc = await formal.file('word/document.xml')!.async('string');

    expect(compactDoc).not.toContain('Attendance');
    expect(formalDoc).toContain('NAME');
    expect(formalDoc).toContain('PHONE NUMBER');
    expect(formalDoc).toContain('DESIGNATION');
    expect(formalDoc).toContain('Sarah');
    expect(formalDoc).toContain('1.0 ATTENDANCE');
  });

  it('escapes unsafe text inside the document', async () => {
    const blob = await buildMinutesDocxBlob({
      template: 'compact',
      minutes: minutes({ title: 'A <b>bad</b> & "title"' }),
      speakerNames: {},
    });
    const zip = await unzip(blob);
    const document = await zip.file('word/document.xml')!.async('string');
    expect(document).not.toContain('<b>bad</b>');
    expect(document).toContain('&lt;b&gt;bad&lt;/b&gt;');
    expect(document).toContain('&amp;');
  });
});

describe('buildMarkdownDocxBlob', () => {
  it('renders headings, lists and inline emphasis into a valid docx', async () => {
    const md = [
      '# Meeting Minutes',
      '',
      '## Summary',
      'The team **agreed** to ship the *beta*.',
      '',
      '## Action items',
      '- Prepare the release notes',
      '- Notify stakeholders',
      '',
      '1. Review the draft',
      '2. Sign off',
    ].join('\n');

    const blob = await buildMarkdownDocxBlob(md);
    expect(blob.type).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );

    const zip = await unzip(blob);
    const document = await zip.file('word/document.xml')!.async('string');

    expect(document).toContain('Heading1');
    expect(document).toContain('Meeting Minutes');
    expect(document).toContain('Heading2');
    expect(document).toContain('Action items');
    expect(document).toContain('<w:b/>');
    expect(document).toContain('Prepare the release notes');
    expect(document).toContain('Review the draft');
    expect(document).toContain('Sign off');
  });

  it('escapes markdown that contains XML-sensitive characters', async () => {
    const blob = await buildMarkdownDocxBlob('# A <tag> & "quote"');
    const zip = await unzip(blob);
    const document = await zip.file('word/document.xml')!.async('string');
    expect(document).not.toContain('<tag>');
    expect(document).toContain('&lt;tag&gt;');
    expect(document).toContain('&amp;');
  });

  it('converts a GFM table into a WordprocessingML table', async () => {
    const md = ['| Name | Role |', '| --- | --- |', '| Sarah | Lead |', '| Memphis | PM |'].join(
      '\n',
    );

    const blob = await buildMarkdownDocxBlob(md);
    const zip = await unzip(blob);
    const document = await zip.file('word/document.xml')!.async('string');

    expect(document).toContain('<w:tbl>');
    expect(document).toContain('Name');
    expect(document).toContain('Sarah');
    expect(document).toContain('PM');
  });
});
