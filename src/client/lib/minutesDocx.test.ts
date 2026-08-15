import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';

import { buildMarkdownDocxBlob } from './minutesDocx';

async function unzip(blob: Blob): Promise<JSZip> {
  return JSZip.loadAsync(await blob.arrayBuffer());
}

describe('buildMarkdownDocxBlob', () => {
  it('produces a valid Office Open XML package', async () => {
    const blob = await buildMarkdownDocxBlob('# Standup');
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
  });

  it('renders headings, lists and inline emphasis', async () => {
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
