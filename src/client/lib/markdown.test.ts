import { describe, expect, it } from 'vitest';

import { markdownToHtml } from './markdown';

describe('markdownToHtml', () => {
  it('renders headings with inline emphasis', () => {
    const html = markdownToHtml('# Meeting\n\nIntro **bold** and *italic*.');
    expect(html).toContain('<h1>Meeting</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
  });

  it('renders bullet and ordered lists', () => {
    const html = markdownToHtml('- Alpha\n- Beta\n\n1. One\n2. Two');
    expect(html).toContain('<ul><li>Alpha</li><li>Beta</li></ul>');
    expect(html).toContain('<ol><li>One</li><li>Two</li></ol>');
  });

  it('renders a GFM table', () => {
    const html = markdownToHtml('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(html).toContain('<table>');
    expect(html).toContain('<th>A</th>');
    expect(html).toContain('<td>1</td>');
  });

  it('escapes HTML from the source text', () => {
    const html = markdownToHtml('p <script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
